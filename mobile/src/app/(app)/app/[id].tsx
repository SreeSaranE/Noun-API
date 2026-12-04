import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  KeyboardAvoidingView,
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
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as Clipboard from "expo-clipboard";
import Ionicons from "@expo/vector-icons/Ionicons";
import { cachedApiRequest, invalidateApiCache } from "../../../api/cache";
import { apiRequest } from "../../../api/client";
import { ApplicationItem, ModelItem, ProviderItem } from "../../../api/types";
import { Button } from "../../../components/ui/Button";
import { EmptyState } from "../../../components/ui/EmptyState";
import { Input } from "../../../components/ui/Input";
import { MultiSelect } from "../../../components/ui/MultiSelect";
import { SkeletonListCard } from "../../../components/ui/Skeleton";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import { useTopBarConfig } from "../../../context/TopBarContext";
import { useToast } from "../../../context/ToastContext";
import { useTheme } from "../../../theme/ThemeContext";
import { fonts, radius, spacing, type } from "../../../theme/tokens";
import { confirmAction } from "../../../utils/confirm";
import { formatCompact, formatKeyTimestamp } from "../../../utils/format";
import { getErrorMessage, parseOptionalPositiveInt } from "../../../utils/validation";

export default function AppDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { pushToast } = useToast();

  const [app, setApp] = useState<ApplicationItem | null>(null);
  const [section, setSection] = useState<"keys" | "limits">("keys");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [generatingKey, setGeneratingKey] = useState(false);

  useFocusEffect(
    useCallback(() => {
      return () => {
        setNewKey(null);
      };
    }, [])
  );

  useEffect(() => {
    if (!newKey) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") {
        setNewKey(null);
      }
    });
    return () => sub.remove();
  }, [newKey]);

  const [rpm, setRpm] = useState("");
  const [rpd, setRpd] = useState("");
  const [tpd, setTpd] = useState("");
  const [concurrent, setConcurrent] = useState("");
  const [allowedProviders, setAllowedProviders] = useState<string[]>([]);
  const [allowedModels, setAllowedModels] = useState<string[]>([]);
  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [models, setModels] = useState<ModelItem[]>([]);
  const [savingLimits, setSavingLimits] = useState(false);

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    };
  }, []);

  const scrollToFocusedInput = useCallback(() => {
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 150);
  }, []);

  const goBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/applications");
    }
  }, [router]);

  const loadApp = useCallback(async (forceApps = false, forceAll = false) => {
    try {
      const [list, provList, modelList] = await Promise.all([
        cachedApiRequest<ApplicationItem[]>("/api/admin/applications", {
          force: forceApps || forceAll,
        }),
        cachedApiRequest<ProviderItem[]>("/api/admin/providers", { force: forceAll }),
        cachedApiRequest<ModelItem[]>("/api/admin/models", { force: forceAll }),
      ]);
      const found = list.find((a) => a.id === id) || null;
      setApp(found);
      setProviders(provList);
      setModels(modelList);
      if (found) {
        setRpm(found.rpm_limit !== null ? String(found.rpm_limit) : "");
        setRpd(found.rpd_limit !== null ? String(found.rpd_limit) : "");
        setTpd(found.tpd_limit !== null ? String(found.tpd_limit) : "");
        setConcurrent(found.max_concurrent !== null ? String(found.max_concurrent) : "");
        setAllowedProviders(found.allowed_providers || []);
        setAllowedModels(found.allowed_models || []);
      }
    } catch (err: any) {
      pushToast(err.message || "Failed to load application", "error");
    } finally {
      setLoading(false);
    }
  }, [id, pushToast]);

  useEffect(() => {
    loadApp();
  }, [loadApp]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadApp(true, true);
    setRefreshing(false);
  };

  async function toggleActive(next: boolean) {
    if (!app) return;
    const prevActive = app.is_active;
    setApp((prev) => (prev ? { ...prev, is_active: next } : prev));
    try {
      const updated = await apiRequest<ApplicationItem>(
        `/api/admin/applications/${app.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ is_active: next }),
        }
      );
      invalidateApiCache("/api/admin/applications");
      invalidateApiCache("/api/admin/analytics");
      setApp(updated);
    } catch (err: any) {
      setApp((prev) => (prev ? { ...prev, is_active: prevActive } : prev));
      pushToast(err.message || "Failed to update application", "error");
    }
  }

  async function generateKey() {
    if (!app || generatingKey) return;
    setGeneratingKey(true);
    try {
      const res = await apiRequest<{ generated_api_key: string }>(
        `/api/admin/applications/${app.id}/keys`,
        { method: "POST", body: JSON.stringify({ label: formatKeyTimestamp() }) }
      );
      setNewKey(res.generated_api_key);
      pushToast("New application key generated", "success");
      invalidateApiCache("/api/admin/applications");
      loadApp(true);
    } catch (err: unknown) {
      pushToast(getErrorMessage(err, "Failed to generate key"), "error");
    } finally {
      setGeneratingKey(false);
    }
  }

  function confirmDeleteKey(keyId: string, label: string) {
    if (!app) return;
    confirmAction(
      "Delete Key",
      `Delete "${label}"? Clients using it will immediately get 401.`,
      async () => {
        try {
          await apiRequest(`/api/admin/applications/${app.id}/keys/${keyId}`, {
            method: "DELETE",
          });
          pushToast("Key deleted", "info");
          invalidateApiCache("/api/admin/applications");
          invalidateApiCache("/api/admin/analytics");
          loadApp(true);
        } catch (err: any) {
          pushToast(err.message || "Failed to delete key", "error");
        }
      },
      "Delete"
    );
  }

  async function saveLimits() {
    if (!app) return;
    const parsedRpm = parseOptionalPositiveInt(rpm, "RPM Limit");
    const parsedRpd = parseOptionalPositiveInt(rpd, "RPD Limit");
    const parsedTpd = parseOptionalPositiveInt(tpd, "TPD Limit");
    const parsedConcurrent = parseOptionalPositiveInt(concurrent, "Max Concurrent");
    const validationErr =
      parsedRpm.error || parsedRpd.error || parsedTpd.error || parsedConcurrent.error;
    if (validationErr) {
      pushToast(validationErr, "error");
      return;
    }

    setSavingLimits(true);
    try {
      await apiRequest(`/api/admin/applications/${app.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          rpm_limit: parsedRpm.value,
          rpd_limit: parsedRpd.value,
          tpd_limit: parsedTpd.value,
          max_concurrent: parsedConcurrent.value,
          allowed_providers: allowedProviders.length > 0 ? allowedProviders : null,
          allowed_models: allowedModels.length > 0 ? allowedModels : null,
        }),
      });
      pushToast("Limits & restrictions saved", "success");
      invalidateApiCache("/api/admin/applications");
      loadApp(true);
    } catch (err: unknown) {
      pushToast(getErrorMessage(err, "Failed to save limits"), "error");
    } finally {
      setSavingLimits(false);
    }
  }

  function confirmDeleteApp() {
    if (!app) return;
    confirmAction(
      "Delete Application",
      `Delete "${app.name}" and revoke all its API keys?`,
      async () => {
        try {
          await apiRequest(`/api/admin/applications/${app.id}`, { method: "DELETE" });
          invalidateApiCache("/api/admin/applications");
          invalidateApiCache("/api/admin/analytics");
          pushToast("Application deleted", "info");
          goBack();
        } catch (err: any) {
          pushToast(err.message || "Failed to delete application", "error");
        }
      }
    );
  }

  async function copyKey() {
    if (!newKey) return;
    try {
      await Clipboard.setStringAsync(newKey);
      pushToast("Copied to clipboard", "success");
    } catch {
      pushToast("Failed to copy", "error");
    }
  }

  useTopBarConfig(
    () => ({
      title: app?.name || "Application",
      minimal: true,
      showBack: true,
      onBack: goBack,
      actions: app
        ? [
            {
              key: "delete-app",
              icon: "trash-outline",
              tone: "danger",
              accessibilityLabel: "Delete application",
              onPress: confirmDeleteApp,
            },
          ]
        : [],
    }),
    [app, goBack]
  );

  const tileBg = colors.surface;
  const providerOptions = useMemo(
    () =>
      providers.map((p) => ({
        value: p.name,
        label: p.name,
        subtitle: p.adapter_type,
      })),
    [providers]
  );

  const modelOptions = useMemo(() => {
    const provNameById = new Map(providers.map((p) => [p.id, p.name]));
    const seenModels = new Set<string>();
    return models.reduce<{ value: string; label: string; subtitle?: string }[]>(
      (acc, m) => {
        const val = m.alias || m.upstream_name;
        if (seenModels.has(val)) return acc;
        seenModels.add(val);
        const pName = provNameById.get(m.provider_id);
        acc.push({
          value: val,
          label: val,
          subtitle: m.alias
            ? `${pName ? `${pName} · ` : ""}${m.upstream_name}`
            : pName,
        });
        return acc;
      },
      []
    );
  }, [providers, models]);

  return (
    <KeyboardAvoidingView
      style={[styles.safe, { backgroundColor: colors.background }]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={insets.top + 52}
    >
      {loading && !app ? (
        <View style={styles.scroll}>
          <SkeletonListCard rows={4} />
        </View>
      ) : !app ? (
        <EmptyState
          title="Application not found"
          actionLabel="Go Back"
          onAction={goBack}
        />
      ) : (
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.textSecondary}
            />
          }
        >
          {/* Hero Title */}
          <View style={styles.heroHeader}>
            <Text style={[styles.heroTitle, { color: colors.text }]}>
              {app.name}
            </Text>
            {app.description ? (
              <Text style={[styles.heroDesc, { color: colors.textSecondary }]}>
                {app.description}
              </Text>
            ) : null}
          </View>

          {/* One-time Generated Key Card */}
          {newKey ? (
            <View
              style={[
                styles.secretCard,
                { backgroundColor: colors.card, borderColor: colors.success },
              ]}
            >
              <View style={styles.secretHeader}>
                <View style={[styles.statusDot, { backgroundColor: colors.success }]} />
                <Text style={[styles.secretTitle, { color: colors.text }]}>
                  Save API key now — shown once
                </Text>
                <Pressable onPress={() => setNewKey(null)} hitSlop={8}>
                  <Ionicons name="close" size={18} color={colors.textSecondary} />
                </Pressable>
              </View>
              <Text
                selectable
                style={[
                  type.caption,
                  styles.secretCode,
                  { backgroundColor: tileBg, color: colors.text },
                ]}
              >
                {newKey}
              </Text>
              <Button title="Copy Key" variant="secondary" size="sm" onPress={copyKey} />
            </View>
          ) : null}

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
                {formatCompact(app.total_requests)}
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
                {formatCompact(app.total_tokens)}
              </Text>
            </View>
          </View>

          {/* Clean Status Card */}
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
                        backgroundColor: app.is_active
                          ? colors.success
                          : colors.textTertiary,
                      },
                    ]}
                  />
                  <Text style={[styles.statusTitle, { color: colors.text }]}>
                    {app.is_active ? "Enabled" : "Disabled"}
                  </Text>
                </View>
                <Text style={[type.caption, { color: colors.textSecondary }]}>
                  {app.is_active
                    ? "Gateway accepts requests from this app"
                    : "All requests blocked for this app"}
                </Text>
              </View>
              <Switch
                value={app.is_active}
                onValueChange={toggleActive}
                accessibilityLabel="Application enabled"
                trackColor={{ false: colors.separator, true: colors.accent }}
              />
            </View>
          </View>

          {/* Segmented Tab Control */}
          <View style={styles.controlsRow}>
            <View style={[styles.segmented, { backgroundColor: tileBg }]}>
              {(["keys", "limits"] as const).map((item) => {
                const active = section === item;
                return (
                  <Pressable
                    key={item}
                    onPress={() => setSection(item)}
                    style={[
                      styles.segBtn,
                      active && { backgroundColor: colors.card },
                    ]}
                  >
                    <Text
                      style={[
                        styles.segText,
                        {
                          color: active ? colors.text : colors.textSecondary,
                          fontFamily: active ? fonts.semiBold : fonts.medium,
                        },
                      ]}
                    >
                      {item === "keys" ? `Keys (${app.keys.length})` : "Limits"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {section === "keys" ? (
              <Pressable
                onPress={generateKey}
                disabled={generatingKey}
                accessibilityRole="button"
                accessibilityState={{ disabled: generatingKey, busy: generatingKey }}
                style={({ pressed }) => [
                  styles.actionPill,
                  {
                    backgroundColor: tileBg,
                    opacity: generatingKey ? 0.45 : pressed ? 0.65 : 1,
                  },
                ]}
              >
                <Text style={[styles.actionPillText, { color: colors.text }]}>
                  {generatingKey ? "Generating..." : "+ Generate"}
                </Text>
              </Pressable>
            ) : null}
          </View>

          {section === "keys" ? (
            <View style={[styles.listCard, { backgroundColor: tileBg }]}>
              {app.keys.length === 0 ? (
                <View style={styles.emptyRow}>
                  <Text style={[type.caption, { color: colors.textSecondary }]}>
                    No API keys generated yet.
                  </Text>
                </View>
              ) : (
                app.keys.map((k, idx) => (
                  <View
                    key={k.id}
                    style={[
                      styles.keyRow,
                      idx > 0 && {
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderTopColor: colors.separator,
                      },
                    ]}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        style={[styles.listTitle, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {k.label}
                      </Text>
                      <Text style={[type.caption, { color: colors.textSecondary }]}>
                        {k.key_prefix}...
                      </Text>
                    </View>
                    <View style={styles.keyActions}>
                      <View>
                        <StatusBadge status={k.is_active ? "active" : "disabled"} />
                      </View>
                      <Pressable
                        onPress={() => confirmDeleteKey(k.id, k.label)}
                        hitSlop={6}
                        style={({ pressed }) => [
                          styles.revokeBtn,
                          {
                            backgroundColor: colors.card,
                            opacity: pressed ? 0.65 : 1,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.revokeText,
                            { color: colors.danger },
                          ]}
                        >
                          Delete
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ))
              )}
            </View>
          ) : (
            <View style={[styles.limitsCard, { backgroundColor: tileBg }]}>
              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Input
                    label="RPM Limit"
                    value={rpm}
                    onChangeText={setRpm}
                    onFocus={scrollToFocusedInput}
                    placeholder="Unlimited"
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Input
                    label="RPD Limit"
                    value={rpd}
                    onChangeText={setRpd}
                    onFocus={scrollToFocusedInput}
                    placeholder="Unlimited"
                    keyboardType="numeric"
                  />
                </View>
              </View>
              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Input
                    label="TPD Limit"
                    value={tpd}
                    onChangeText={setTpd}
                    onFocus={scrollToFocusedInput}
                    placeholder="Unlimited"
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Max Concurrent"
                    value={concurrent}
                    onChangeText={setConcurrent}
                    onFocus={scrollToFocusedInput}
                    placeholder="Unlimited"
                    keyboardType="numeric"
                  />
                </View>
              </View>
              <MultiSelect
                label="Allowed Providers"
                placeholder="All providers (unrestricted)"
                options={providerOptions}
                selected={allowedProviders}
                onChange={setAllowedProviders}
                emptyText="No providers configured yet."
              />
              <MultiSelect
                label="Allowed Models"
                placeholder="All models (unrestricted)"
                options={modelOptions}
                selected={allowedModels}
                onChange={setAllowedModels}
                emptyText="No models configured yet."
              />
              <Button
                title="Save Limits"
                loading={savingLimits}
                onPress={saveLimits}
              />
            </View>
          )}
        </ScrollView>
      )}
    </KeyboardAvoidingView>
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
  heroDesc: {
    fontFamily: fonts.regular,
    fontSize: 14,
    marginTop: 4,
  },
  secretCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  secretHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  secretTitle: {
    fontFamily: fonts.medium,
    fontSize: 14,
    flex: 1,
  },
  secretCode: {
    fontFamily: "monospace",
    padding: spacing.sm + 2,
    borderRadius: radius.sm,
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
  },
  controlsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  segmented: {
    flexDirection: "row",
    borderRadius: radius.md,
    padding: 3,
  },
  segBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radius.sm + 1,
  },
  segText: {
    fontSize: 13,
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
  listCard: {
    borderRadius: 18,
    overflow: "hidden",
    marginBottom: spacing.md,
  },
  keyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 5,
  },
  listTitle: {
    fontFamily: fonts.medium,
    fontSize: 14,
  },
  keyActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  revokeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  revokeText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  limitsCard: {
    borderRadius: 18,
    padding: spacing.md,
    gap: spacing.md,
  },
  twoCol: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  emptyRow: {
    padding: spacing.md,
    alignItems: "center",
  },
});
