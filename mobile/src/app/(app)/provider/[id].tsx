import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { cachedApiRequest, invalidateApiCache } from "../../../api/cache";
import { apiRequest } from "../../../api/client";
import { ProviderItem, ProviderKeyItem } from "../../../api/types";
import { Button } from "../../../components/ui/Button";
import { EmptyState } from "../../../components/ui/EmptyState";
import { Input } from "../../../components/ui/Input";
import { SkeletonListCard } from "../../../components/ui/Skeleton";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import { useTopBarConfig } from "../../../context/TopBarContext";
import { useToast } from "../../../context/ToastContext";
import { useTheme } from "../../../theme/ThemeContext";
import { fonts, radius, spacing, type } from "../../../theme/tokens";
import { confirmAction } from "../../../utils/confirm";
import { formatAdapter, formatCompact, formatStrategy } from "../../../utils/format";
import {
  getErrorMessage,
  parseOptionalPositiveInt,
  parsePositiveInt,
} from "../../../utils/validation";

export default function ProviderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, scheme } = useTheme();
  const { pushToast } = useToast();

  const [provider, setProvider] = useState<ProviderItem | null>(null);
  const [keys, setKeys] = useState<ProviderKeyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [kLabel, setKLabel] = useState("");
  const [kSecret, setKSecret] = useState("");
  const [kPriority, setKPriority] = useState("100");
  const [kQuota, setKQuota] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const [busyKeyId, setBusyKeyId] = useState<string | null>(null);

  const goBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/providers");
    }
  }, [router]);

  const loadData = useCallback(async (force = false) => {
    if (!id) return;
    try {
      const keyQuery = new URLSearchParams({ provider_id: id }).toString();
      const [pList, kList] = await Promise.all([
        cachedApiRequest<ProviderItem[]>("/api/admin/providers", { force }),
        cachedApiRequest<ProviderKeyItem[]>(`/api/admin/keys?${keyQuery}`, { force }),
      ]);
      setProvider(pList.find((p) => p.id === id) || null);
      setKeys(kList);
    } catch (err: unknown) {
      pushToast(getErrorMessage(err, "Failed to load provider"), "error");
    } finally {
      setLoading(false);
    }
  }, [id, pushToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData(true);
    setRefreshing(false);
  };

  async function toggleEnabled(next: boolean) {
    if (!provider) return;
    const prevEnabled = provider.is_enabled;
    setProvider((prev) => (prev ? { ...prev, is_enabled: next } : prev));
    try {
      const updated = await apiRequest<ProviderItem>(
        `/api/admin/providers/${provider.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ is_enabled: next }),
        }
      );
      invalidateApiCache("/api/admin/providers");
      invalidateApiCache("/api/admin/analytics");
      setProvider(updated);
    } catch (err: any) {
      setProvider((prev) => (prev ? { ...prev, is_enabled: prevEnabled } : prev));
      pushToast(err.message || "Failed to update provider", "error");
    }
  }

  async function handleAddKey() {
    if (!kLabel.trim() || !kSecret.trim()) {
      pushToast("Label and API key are required", "error");
      return;
    }
    const parsedPriority = parsePositiveInt(kPriority, "Priority", 100);
    const parsedQuota = parseOptionalPositiveInt(kQuota, "Manual Quota Limit");
    const validationErr = parsedPriority.error || parsedQuota.error;
    if (validationErr) {
      pushToast(validationErr, "error");
      return;
    }
    if (!id) return;
    setSavingKey(true);
    try {
      await apiRequest(`/api/admin/providers/${encodeURIComponent(id)}/keys`, {
        method: "POST",
        body: JSON.stringify({
          label: kLabel.trim(),
          api_key: kSecret.trim(),
          priority: parsedPriority.value,
          manual_quota_limit: parsedQuota.value,
        }),
      });
      setKLabel("");
      setKSecret("");
      setKPriority("100");
      setKQuota("");
      setAddOpen(false);
      pushToast("Upstream key encrypted & saved", "success");
      invalidateApiCache("/api/admin/keys");
      invalidateApiCache("/api/admin/analytics");
      loadData(true);
    } catch (err: unknown) {
      pushToast(getErrorMessage(err, "Failed to add key"), "error");
    } finally {
      setSavingKey(false);
    }
  }

  async function testKey(keyId: string) {
    setBusyKeyId(keyId);
    try {
      const res = await apiRequest<{ valid: boolean; message: string }>(
        `/api/admin/keys/${keyId}/test`,
        { method: "POST" }
      );
      invalidateApiCache("/api/admin/keys");
      invalidateApiCache("/api/admin/analytics");
      pushToast(res.message, res.valid ? "success" : "error");
      loadData(true);
    } catch (err: any) {
      pushToast(err.message || "Key test failed", "error");
    } finally {
      setBusyKeyId(null);
    }
  }

  async function resetKey(keyId: string) {
    setBusyKeyId(keyId);
    try {
      await apiRequest(`/api/admin/keys/${keyId}/reset`, { method: "POST" });
      invalidateApiCache("/api/admin/keys");
      invalidateApiCache("/api/admin/analytics");
      pushToast("Key reset to active", "success");
      loadData(true);
    } catch (err: any) {
      pushToast(err.message || "Failed to reset key", "error");
    } finally {
      setBusyKeyId(null);
    }
  }

  function confirmDeleteKey(key: ProviderKeyItem) {
    confirmAction("Delete Upstream Key", `Delete "${key.label}"?`, async () => {
      try {
        await apiRequest(`/api/admin/keys/${key.id}`, { method: "DELETE" });
        invalidateApiCache("/api/admin/keys");
        invalidateApiCache("/api/admin/analytics");
        pushToast("Key deleted", "info");
        setKeys((prev) => prev.filter((item) => item.id !== key.id));
      } catch (err: any) {
        pushToast(err.message || "Failed to delete key", "error");
      }
    });
  }

  function confirmDeleteProvider() {
    if (!provider) return;
    confirmAction(
      "Delete Provider",
      `Delete "${provider.name}" and all its upstream keys and models?`,
      async () => {
        try {
          await apiRequest(`/api/admin/providers/${provider.id}`, {
            method: "DELETE",
          });
          invalidateApiCache("/api/admin/providers");
          invalidateApiCache("/api/admin/keys");
          invalidateApiCache("/api/admin/models");
          invalidateApiCache("/api/admin/routing");
          invalidateApiCache("/api/admin/analytics");
          pushToast("Provider deleted", "info");
          goBack();
        } catch (err: any) {
          pushToast(err.message || "Failed to delete provider", "error");
        }
      }
    );
  }

  useTopBarConfig(
    () => ({
      title: provider?.name || "Provider",
      minimal: true,
      showBack: true,
      onBack: goBack,
      actions: provider
        ? [
            {
              key: "delete-provider",
              icon: "trash-outline" as const,
              tone: "danger" as const,
              accessibilityLabel: "Delete provider",
              onPress: confirmDeleteProvider,
            },
          ]
        : [],
    }),
    [provider, goBack]
  );

  const tileBg = colors.surface;
  const fillBg = colors.quotaFill;

  const totalRequests = keys.reduce((sum, k) => sum + k.total_requests, 0);
  const totalTokens = keys.reduce((sum, k) => sum + k.estimated_tokens, 0);

  return (
    <View style={[styles.safe, { backgroundColor: colors.background }]}>
      {loading && !provider ? (
        <View style={styles.scroll}>
          <SkeletonListCard rows={4} />
        </View>
      ) : !provider ? (
        <EmptyState
          title="Provider not found"
          actionLabel="Go Back"
          onAction={goBack}
        />
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.textSecondary}
            />
          }
        >
          {/* Hero Header */}
          <View style={styles.heroHeader}>
            <Text style={[styles.heroTitle, { color: colors.text }]}>
              {provider.name}
            </Text>
            <Text style={[styles.heroSub, { color: colors.textSecondary }]}>
              {formatAdapter(provider.adapter_type)} ·{" "}
              {formatStrategy(provider.key_selection_strategy)}
            </Text>
          </View>

          {/* 2-Column Bento Metrics */}
          <View style={styles.bentoRow}>
            <View style={[styles.bentoTile, { backgroundColor: tileBg }]}>
              <Text style={[styles.tileTitle, { color: colors.text }]}>
                Requests.
              </Text>
              <Text
                style={[styles.bentoValue, { color: colors.text }]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatCompact(totalRequests)}
              </Text>
            </View>

            <View style={[styles.bentoTile, { backgroundColor: tileBg }]}>
              <Text style={[styles.tileTitle, { color: colors.text }]}>
                Tokens.
              </Text>
              <Text
                style={[styles.bentoValue, { color: colors.text }]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatCompact(totalTokens)}
              </Text>
            </View>
          </View>

          {/* Clean Status & Endpoint Card */}
          <View
            style={[
              styles.statusCard,
              { backgroundColor: colors.card, borderColor: colors.separator },
            ]}
          >
            <View style={styles.statusRow}>
              <View style={styles.statusLeft}>
                <View style={styles.statusInline}>
                  <View
                    style={[
                      styles.statusDot,
                      {
                        backgroundColor: !provider.is_enabled
                          ? colors.textTertiary
                          : provider.health_status === "healthy"
                            ? colors.success
                            : provider.health_status === "degraded"
                              ? colors.warning
                              : colors.danger,
                      },
                    ]}
                  />
                  <Text style={[styles.statusTitle, { color: colors.text }]}>
                    {provider.is_enabled
                      ? provider.health_status === "healthy"
                        ? "Healthy"
                        : provider.health_status
                      : "Disabled"}
                  </Text>
                </View>
                <Text
                  style={[type.caption, { color: colors.textSecondary }]}
                  numberOfLines={1}
                >
                  {provider.base_url}
                </Text>
              </View>
              <Switch
                value={provider.is_enabled}
                onValueChange={toggleEnabled}
                accessibilityLabel="Provider enabled"
                trackColor={{ false: colors.separator, true: colors.accent }}
              />
            </View>
          </View>

          {/* Upstream Keys Header */}
          <View style={styles.sectionHeader}>
            <Text style={[styles.blockLabel, { color: colors.textTertiary }]}>
              Upstream keys ({keys.length})
            </Text>
            <Pressable
              onPress={() => setAddOpen(true)}
              style={({ pressed }) => [
                styles.actionPill,
                { backgroundColor: tileBg, opacity: pressed ? 0.65 : 1 },
              ]}
            >
              <Text style={[styles.actionPillText, { color: colors.text }]}>
                + Add Key
              </Text>
            </Pressable>
          </View>

          {keys.length === 0 ? (
            <EmptyState
              title="No keys registered"
              description="Add an upstream API key for this provider."
              actionLabel="Add Key"
              onAction={() => setAddOpen(true)}
            />
          ) : (
            <View style={styles.keyList}>
              {keys.map((k) => {
                const busy = busyKeyId === k.id;
                const quotaRatio =
                  k.manual_quota_limit && k.manual_quota_limit > 0
                    ? Math.min(1, k.estimated_tokens / k.manual_quota_limit)
                    : null;

                return (
                  <View
                    key={k.id}
                    style={[styles.keyCard, { backgroundColor: tileBg }]}
                  >
                    <View style={styles.keyTop}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text
                          style={[styles.keyTitle, { color: colors.text }]}
                          numberOfLines={1}
                        >
                          {k.label}
                        </Text>
                        <Text style={[type.caption, { color: colors.textSecondary }]}>
                          {k.successful_requests}/{k.total_requests} reqs ·{" "}
                          {formatCompact(k.estimated_tokens)}
                          {k.manual_quota_limit
                            ? ` / ${formatCompact(k.manual_quota_limit)}`
                            : ""}{" "}
                          tok
                          {k.rate_limit_events > 0
                            ? ` · ${k.rate_limit_events} 429s`
                            : ""}
                        </Text>
                      </View>
                      <View>
                        <StatusBadge status={k.status} />
                      </View>
                    </View>

                    {quotaRatio !== null ? (
                      <View
                        style={[
                          styles.quotaTrack,
                          { backgroundColor: colors.card },
                        ]}
                      >
                        <View
                          style={[
                            styles.quotaFill,
                            {
                              width: `${Math.max(4, Math.round(quotaRatio * 100))}%`,
                              backgroundColor:
                                quotaRatio > 0.85 ? colors.danger : fillBg,
                            },
                          ]}
                        />
                      </View>
                    ) : null}

                    <View style={styles.keyActions}>
                      <Pressable
                        onPress={() => testKey(k.id)}
                        disabled={busy}
                        style={({ pressed }) => [
                          styles.keyPill,
                          {
                            backgroundColor: colors.card,
                            opacity: busy || pressed ? 0.6 : 1,
                          },
                        ]}
                      >
                        {busy ? (
                          <ActivityIndicator size="small" color={colors.text} />
                        ) : (
                          <Text style={[styles.keyPillText, { color: colors.text }]}>
                            Test
                          </Text>
                        )}
                      </Pressable>

                      {k.status !== "active" ? (
                        <Pressable
                          onPress={() => resetKey(k.id)}
                          disabled={busy}
                          style={({ pressed }) => [
                            styles.keyPill,
                            {
                              backgroundColor: colors.card,
                              opacity: busy || pressed ? 0.6 : 1,
                            },
                          ]}
                        >
                          <Text style={[styles.keyPillText, { color: colors.text }]}>
                            Reset
                          </Text>
                        </Pressable>
                      ) : null}

                      <Pressable
                        onPress={() => confirmDeleteKey(k)}
                        disabled={busy}
                        style={({ pressed }) => [
                          styles.keyPill,
                          {
                            backgroundColor: colors.card,
                            opacity: busy || pressed ? 0.6 : 1,
                          },
                        ]}
                      >
                        <Text
                          style={[styles.keyPillText, { color: colors.danger }]}
                        >
                          Delete
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </ScrollView>
      )}

      {/* Add Upstream Key Bottom Sheet */}
      <Modal
        visible={addOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAddOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.backdrop}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <Pressable
            style={styles.backdropDismiss}
            onPress={() => setAddOpen(false)}
          />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.card,
                borderColor: colors.separator,
                paddingBottom: Math.max(insets.bottom, spacing.lg),
              },
            ]}
          >
            <View
              style={[styles.sheetHandle, { backgroundColor: colors.separator }]}
            />
            <Text style={[styles.sheetTitle, { color: colors.text }]}>
              Add Upstream Key
            </Text>
            <View style={styles.form}>
              <Input
                label="Label"
                value={kLabel}
                onChangeText={setKLabel}
                placeholder="e.g. Gemini Key 1"
              />
              <Input
                label="API Key"
                value={kSecret}
                onChangeText={setKSecret}
                placeholder="AIza..."
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
              />
              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Priority"
                    value={kPriority}
                    onChangeText={setKPriority}
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Token Cap (optional)"
                    value={kQuota}
                    onChangeText={setKQuota}
                    placeholder="Unlimited"
                    keyboardType="numeric"
                  />
                </View>
              </View>
              <View style={styles.sheetActions}>
                <Button
                  title="Cancel"
                  variant="secondary"
                  size="sm"
                  onPress={() => setAddOpen(false)}
                />
                <Button
                  title="Save Key"
                  size="sm"
                  loading={savingKey}
                  onPress={handleAddKey}
                />
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: {
    paddingHorizontal: spacing.md + 4,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl * 2,
  },
  heroHeader: {
    marginBottom: spacing.lg,
  },
  heroTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.7,
  },
  heroSub: {
    fontFamily: fonts.regular,
    fontSize: 14,
    marginTop: 4,
  },
  bentoRow: {
    flexDirection: "row",
    gap: spacing.sm + 4,
    marginBottom: spacing.md,
  },
  bentoTile: {
    flex: 1,
    borderRadius: 18,
    padding: spacing.md,
    minHeight: 112,
    justifyContent: "space-between",
  },
  tileTitle: {
    fontFamily: fonts.medium,
    fontSize: 14,
    letterSpacing: -0.1,
  },
  bentoValue: {
    fontFamily: fonts.regular,
    fontSize: 28,
    letterSpacing: -0.8,
    marginTop: spacing.md,
  },
  statusCard: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  statusLeft: {
    flex: 1,
    gap: 3,
  },
  statusInline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 15,
    textTransform: "capitalize",
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm + 2,
  },
  blockLabel: {
    fontFamily: fonts.medium,
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginLeft: 2,
  },
  actionPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.md,
  },
  actionPillText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  keyList: {
    gap: spacing.sm + 4,
  },
  keyCard: {
    borderRadius: 18,
    padding: spacing.md,
    gap: spacing.sm + 4,
  },
  keyTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: spacing.sm,
  },
  keyTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 15,
  },
  quotaTrack: {
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
  },
  quotaFill: {
    height: "100%",
    borderRadius: 3,
  },
  keyActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  keyPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    minWidth: 56,
    alignItems: "center",
  },
  keyPillText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
    justifyContent: "flex-end",
  },
  backdropDismiss: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm + 4,
    paddingBottom: spacing.xl,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: spacing.md,
  },
  sheetTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 20,
    letterSpacing: -0.3,
    marginBottom: spacing.md,
  },
  form: { gap: spacing.md },
  twoCol: { flexDirection: "row", gap: spacing.sm },
  sheetActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
});
