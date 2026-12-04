import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { cachedApiRequest, invalidateApiCache } from "../../api/cache";
import { apiRequest } from "../../api/client";
import { ProviderItem, RoutingPolicyItem } from "../../api/types";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { Input } from "../../components/ui/Input";
import { MultiSelect } from "../../components/ui/MultiSelect";
import { SectionError, SkeletonListCard } from "../../components/ui/Skeleton";
import { useTopBarConfig } from "../../context/TopBarContext";
import { useToast } from "../../context/ToastContext";
import { useTheme } from "../../theme/ThemeContext";
import { fonts, radius, spacing, type } from "../../theme/tokens";
import { confirmAction } from "../../utils/confirm";

export default function RoutingScreen() {
  const { colors, scheme } = useTheme();
  const { pushToast } = useToast();

  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [policies, setPolicies] = useState<RoutingPolicyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState("");
  const [pattern, setPattern] = useState("");
  const [primaryId, setPrimaryId] = useState("");
  const [fallbackIds, setFallbackIds] = useState<string[]>([]);
  const [maxRetries, setMaxRetries] = useState("3");
  const [timeoutSec, setTimeoutSec] = useState("60");
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async (force = false) => {
    try {
      setError(null);
      const [p, r] = await Promise.all([
        cachedApiRequest<ProviderItem[]>("/api/admin/providers", { force }),
        cachedApiRequest<RoutingPolicyItem[]>("/api/admin/routing", { force }),
      ]);
      setProviders(p);
      setPolicies(r);
      if (p.length > 0) setPrimaryId((prev) => prev || p[0].id);
    } catch (err: any) {
      const msg = err.message || "Failed to load routing policies";
      setError(msg);
      pushToast(msg, "error");
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData(true);
    setRefreshing(false);
  };

  async function handleCreate() {
    if (!name.trim() || !pattern.trim() || !primaryId) {
      pushToast("Fill policy name, pattern, and primary provider", "error");
      return;
    }
    const parsedRetries =
      maxRetries.trim() !== "" && !Number.isNaN(Number(maxRetries))
        ? Number(maxRetries)
        : 3;
    const parsedTimeout =
      timeoutSec.trim() !== "" && !Number.isNaN(Number(timeoutSec))
        ? Number(timeoutSec)
        : 60;

    setSaving(true);
    try {
      await apiRequest("/api/admin/routing", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          model_pattern: pattern.trim(),
          primary_provider_id: primaryId,
          fallback_provider_ids: fallbackIds.length > 0 ? fallbackIds : null,
          max_retries: parsedRetries,
          timeout_seconds: parsedTimeout,
        }),
      });
      setName("");
      setPattern("");
      setFallbackIds([]);
      setMaxRetries("3");
      setTimeoutSec("60");
      setAddOpen(false);
      pushToast("Routing policy created", "success");
      invalidateApiCache("/api/admin/routing");
      loadData(true);
    } catch (err: any) {
      pushToast(err.message || "Failed to create policy", "error");
    } finally {
      setSaving(false);
    }
  }

  async function togglePolicy(policy: RoutingPolicyItem, next: boolean) {
    setPolicies((prev) =>
      prev.map((item) =>
        item.id === policy.id ? { ...item, is_enabled: next } : item
      )
    );
    try {
      const updated = await apiRequest<RoutingPolicyItem>(
        `/api/admin/routing/${policy.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ is_enabled: next }),
        }
      );
      invalidateApiCache("/api/admin/routing");
      setPolicies((prev) =>
        prev.map((item) => (item.id === policy.id ? updated : item))
      );
    } catch (err: any) {
      setPolicies((prev) =>
        prev.map((item) =>
          item.id === policy.id
            ? { ...item, is_enabled: policy.is_enabled }
            : item
        )
      );
      pushToast(err.message || "Failed to update policy", "error");
    }
  }

  function confirmDelete(policy: RoutingPolicyItem) {
    confirmAction(
      "Delete Routing Policy",
      `Delete "${policy.name}"?`,
      async () => {
        try {
          await apiRequest(`/api/admin/routing/${policy.id}`, {
            method: "DELETE",
          });
          invalidateApiCache("/api/admin/routing");
          pushToast("Policy deleted", "info");
          setPolicies((prev) => prev.filter((item) => item.id !== policy.id));
        } catch (err: any) {
          pushToast(err.message || "Failed to delete policy", "error");
        }
      }
    );
  }

  const provMap = useMemo(
    () => Object.fromEntries(providers.map((p) => [p.id, p.name])),
    [providers]
  );

  useTopBarConfig(
    () => ({
      title: "Routing",
      minimal: true,
      actions: [
        {
          key: "add-policy",
          label: "+ New",
          disabled: providers.length === 0,
          onPress: () => setAddOpen(true),
        },
      ],
    }),
    [providers.length]
  );

  const enabledCount = useMemo(
    () => policies.filter((p) => p.is_enabled).length,
    [policies]
  );
  const pillBg = colors.pill;
  const tileBg = colors.surface;

  const fallbackOptions = useMemo(
    () =>
      providers
        .filter((p) => p.id !== primaryId)
        .map((p) => ({
          value: p.id,
          label: p.name,
          subtitle: p.adapter_type,
        })),
    [providers, primaryId]
  );

  return (
    <View style={[styles.safe, { backgroundColor: colors.background }]}>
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
        {/* Editorial Hero Header */}
        <View style={styles.heroHeader}>
          <Text style={[styles.heroTitle, { color: colors.text }]}>
            Routing
          </Text>
          {policies.length > 0 ? (
            <View style={styles.chipRow}>
              <View style={[styles.metricChip, { backgroundColor: pillBg }]}>
                <Text
                  style={[styles.metricChipText, { color: colors.textSecondary }]}
                >
                  {enabledCount}/{policies.length} active
                </Text>
              </View>
            </View>
          ) : null}
        </View>

        {loading && policies.length === 0 ? (
          <SkeletonListCard rows={3} />
        ) : error && policies.length === 0 ? (
          <SectionError message={error} onRetry={loadData} />
        ) : policies.length === 0 ? (
          <EmptyState
            title="No routing policies"
            description={
              providers.length === 0
                ? "Add a provider first before creating routing policies."
                : "Create a wildcard pattern policy to customize provider routing."
            }
            actionLabel={providers.length > 0 ? "Add Policy" : undefined}
            onAction={
              providers.length > 0 ? () => setAddOpen(true) : undefined
            }
          />
        ) : (
          <View style={styles.list}>
            {policies.map((p) => {
              const fallbacks = (p.fallback_provider_ids || [])
                .map((fid) => provMap[fid] || fid)
                .filter(Boolean);
              return (
                <View
                  key={p.id}
                  style={[styles.policyCard, { backgroundColor: tileBg }]}
                >
                  <View style={styles.topRow}>
                    <View style={styles.titleCol}>
                      <View style={styles.titleRow}>
                        <View
                          style={[
                            styles.statusDot,
                            {
                              backgroundColor: p.is_enabled
                                ? colors.success
                                : colors.textTertiary,
                            },
                          ]}
                        />
                        <Text
                          style={[styles.policyName, { color: colors.text }]}
                          numberOfLines={1}
                        >
                          {p.name}
                        </Text>
                      </View>
                      <Text
                        style={[styles.routeText, { color: colors.textSecondary }]}
                        numberOfLines={1}
                      >
                        {provMap[p.primary_provider_id] || p.primary_provider_id}
                        {fallbacks.length > 0
                          ? ` · fallback: ${fallbacks.join(", ")}`
                          : ""}
                      </Text>
                    </View>

                    <Switch
                      value={p.is_enabled}
                      onValueChange={(next) => togglePolicy(p, next)}
                      accessibilityLabel={`Toggle ${p.name}`}
                      trackColor={{ false: colors.separator, true: colors.accent }}
                    />
                  </View>

                  <View style={styles.bottomRow}>
                    <View style={styles.metaPills}>
                      <View
                        style={[styles.patternTag, { backgroundColor: colors.card }]}
                      >
                        <Text
                          style={[styles.patternText, { color: colors.text }]}
                          numberOfLines={1}
                        >
                          {p.model_pattern}
                        </Text>
                      </View>
                      <Text
                        style={[type.caption, { color: colors.textTertiary }]}
                      >
                        {p.max_retries} retries · {p.timeout_seconds}s
                      </Text>
                    </View>

                    <Pressable
                      onPress={() => confirmDelete(p)}
                      hitSlop={6}
                      style={({ pressed }) => [
                        styles.deletePill,
                        {
                          backgroundColor: colors.card,
                          opacity: pressed ? 0.65 : 1,
                        },
                      ]}
                    >
                      <Text style={[styles.deleteText, { color: colors.danger }]}>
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

      {/* Add Routing Policy Modal */}
      <Modal
        visible={addOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAddOpen(false)}
      >
        <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
          <ScrollView
            contentContainerStyle={styles.modalScroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setAddOpen(false)}
            />
            <View
              style={[
                styles.sheet,
                { backgroundColor: colors.card, borderColor: colors.separator },
              ]}
            >
              <Text style={[styles.sheetTitle, { color: colors.text }]}>
                New Routing Policy
              </Text>
              <View style={styles.form}>
                <Input
                  label="Policy Name"
                  value={name}
                  onChangeText={setName}
                  placeholder="e.g. Gemini Wildcard"
                />
                <Input
                  label="Model Pattern"
                  value={pattern}
                  onChangeText={setPattern}
                  placeholder="e.g. gemini-*"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <View style={{ gap: spacing.xs + 2 }}>
                  <Text
                    style={[
                      type.caption,
                      { color: colors.textSecondary, fontWeight: "500" },
                    ]}
                  >
                    Primary Provider
                  </Text>
                  <View style={styles.chipsWrap}>
                    {providers.map((p) => {
                      const active = primaryId === p.id;
                      return (
                        <Pressable
                          key={p.id}
                          onPress={() => {
                            setPrimaryId(p.id);
                            setFallbackIds((prev) =>
                              prev.filter((fid) => fid !== p.id)
                            );
                          }}
                          style={[
                            styles.providerChip,
                            {
                              backgroundColor: active ? colors.text : tileBg,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.providerChipText,
                              {
                                color: active
                                  ? colors.card
                                  : colors.textSecondary,
                                fontFamily: active
                                  ? fonts.semiBold
                                  : fonts.medium,
                              },
                            ]}
                          >
                            {p.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {fallbackOptions.length > 0 ? (
                  <MultiSelect
                    label="Fallback Providers (optional)"
                    placeholder="None"
                    options={fallbackOptions}
                    selected={fallbackIds}
                    onChange={setFallbackIds}
                    inline
                  />
                ) : null}

                <View style={styles.twoCol}>
                  <View style={{ flex: 1 }}>
                    <Input
                      label="Max Retries"
                      value={maxRetries}
                      onChangeText={setMaxRetries}
                      keyboardType="numeric"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Input
                      label="Timeout (sec)"
                      value={timeoutSec}
                      onChangeText={setTimeoutSec}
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
                    title="Save"
                    size="sm"
                    loading={saving}
                    onPress={handleCreate}
                  />
                </View>
              </View>
            </View>
          </ScrollView>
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
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.8,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs + 2,
    marginTop: spacing.sm + 2,
  },
  metricChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  metricChipText: {
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  list: {
    gap: spacing.sm + 4,
  },
  policyCard: {
    borderRadius: 18,
    padding: spacing.md,
    gap: spacing.sm + 2,
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: spacing.md,
  },
  titleCol: {
    flex: 1,
    gap: 3,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  policyName: {
    fontFamily: fonts.semiBold,
    fontSize: 16,
    letterSpacing: -0.2,
    flex: 1,
  },
  routeText: {
    fontFamily: fonts.regular,
    fontSize: 13,
    marginLeft: 16,
  },
  bottomRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  metaPills: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    flex: 1,
  },
  patternTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm - 2,
  },
  patternText: {
    fontFamily: "monospace",
    fontSize: 12,
  },
  deletePill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.full,
  },
  deleteText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
  },
  modalScroll: {
    flexGrow: 1,
    justifyContent: "flex-start",
    paddingHorizontal: spacing.md + 4,
    paddingTop: 68,
    paddingBottom: spacing.xl,
  },
  sheet: {
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.lg,
  },
  sheetTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 20,
    letterSpacing: -0.3,
    marginBottom: spacing.md,
  },
  form: { gap: spacing.md },
  chipsWrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs + 2 },
  providerChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.md,
  },
  providerChipText: {
    fontSize: 13,
  },
  twoCol: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  sheetActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
});
