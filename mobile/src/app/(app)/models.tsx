import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { cachedApiRequest, invalidateApiCache } from "../../api/cache";
import { apiRequest } from "../../api/client";
import { AvailableModelItem, ModelItem, ProviderItem } from "../../api/types";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { Input } from "../../components/ui/Input";
import { SectionError, SkeletonListCard } from "../../components/ui/Skeleton";
import { useTopBarConfig } from "../../context/TopBarContext";
import { useToast } from "../../context/ToastContext";
import { useTheme } from "../../theme/ThemeContext";
import { fonts, radius, spacing, type } from "../../theme/tokens";
import { confirmAction } from "../../utils/confirm";

export default function ModelsScreen() {
  const { colors, scheme } = useTheme();
  const { pushToast } = useToast();

  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [models, setModels] = useState<ModelItem[]>([]);
  const [filter, setFilter] = useState<"all" | "enabled" | "disabled">("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [providerId, setProviderId] = useState("");
  const [upstreamName, setUpstreamName] = useState("");
  const [selectedContextLimit, setSelectedContextLimit] = useState<number | null>(null);
  const [alias, setAlias] = useState("");
  const [saving, setSaving] = useState(false);

  const [availableCache, setAvailableCache] = useState<
    Record<string, AvailableModelItem[]>
  >({});
  const availableCacheRef = useRef<Record<string, AvailableModelItem[]>>({});
  const [loadingAvailable, setLoadingAvailable] = useState(false);
  const [availableError, setAvailableError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState("");

  const loadData = useCallback(async (force = false) => {
    try {
      setError(null);
      const [p, m] = await Promise.all([
        cachedApiRequest<ProviderItem[]>("/api/admin/providers", { force }),
        cachedApiRequest<ModelItem[]>("/api/admin/models", { force }),
      ]);
      setProviders(p);
      setModels(m);
      if (p.length > 0) setProviderId((prev) => prev || p[0].id);
    } catch (err: any) {
      const msg = err.message || "Failed to load models";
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

  const fetchAvailableModels = useCallback(
    async (pid: string, force = false) => {
      if (!pid) return;
      if (!force && availableCacheRef.current[pid]) {
        setAvailableError(null);
        return;
      }
      setLoadingAvailable(true);
      setAvailableError(null);
      try {
        const list = await apiRequest<AvailableModelItem[]>(
          `/api/admin/providers/${pid}/available-models${force ? "?refresh=true" : ""}`
        );
        availableCacheRef.current = { ...availableCacheRef.current, [pid]: list };
        setAvailableCache(availableCacheRef.current);
      } catch (err: any) {
        setAvailableError(err.message || "Could not fetch upstream models");
      } finally {
        setLoadingAvailable(false);
      }
    },
    []
  );

  useEffect(() => {
    if (addOpen && providerId) {
      fetchAvailableModels(providerId);
    }
  }, [addOpen, providerId, fetchAvailableModels]);

  async function handleCreate() {
    if (!providerId || !upstreamName.trim()) {
      pushToast("Select a provider and upstream model", "error");
      return;
    }
    setSaving(true);
    try {
      await apiRequest("/api/admin/models", {
        method: "POST",
        body: JSON.stringify({
          provider_id: providerId,
          upstream_name: upstreamName.trim(),
          alias: alias.trim() || null,
          context_limit: selectedContextLimit,
        }),
      });
      setUpstreamName("");
      setSelectedContextLimit(null);
      setAlias("");
      setModelSearch("");
      setPickerOpen(false);
      setAddOpen(false);
      pushToast("Model added", "success");
      invalidateApiCache("/api/admin/models");
      invalidateApiCache("/api/admin/analytics");
      loadData(true);
    } catch (err: any) {
      pushToast(err.message || "Failed to register model", "error");
    } finally {
      setSaving(false);
    }
  }

  async function toggleModel(m: ModelItem, next: boolean) {
    setModels((prev) =>
      prev.map((item) => (item.id === m.id ? { ...item, is_enabled: next } : item))
    );
    try {
      const updated = await apiRequest<ModelItem>(`/api/admin/models/${m.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_enabled: next }),
      });
      invalidateApiCache("/api/admin/models");
      invalidateApiCache("/api/admin/analytics");
      setModels((prev) =>
        prev.map((item) => (item.id === m.id ? updated : item))
      );
    } catch (err: any) {
      setModels((prev) =>
        prev.map((item) => (item.id === m.id ? { ...item, is_enabled: m.is_enabled } : item))
      );
      pushToast(err.message || "Failed to update model", "error");
    }
  }

  function confirmDelete(m: ModelItem) {
    confirmAction(
      "Delete Model",
      `Delete "${m.alias || m.upstream_name}"?`,
      async () => {
        try {
          await apiRequest(`/api/admin/models/${m.id}`, { method: "DELETE" });
          invalidateApiCache("/api/admin/models");
          invalidateApiCache("/api/admin/analytics");
          pushToast("Model deleted", "info");
          setModels((prev) => prev.filter((item) => item.id !== m.id));
        } catch (err: any) {
          pushToast(err.message || "Failed to delete model", "error");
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
      title: "Models",
      minimal: true,
      actions: [
        {
          key: "add-model",
          label: "+ New",
          disabled: providers.length === 0,
          onPress: () => setAddOpen(true),
        },
      ],
    }),
    [providers.length]
  );

  const enabledCount = useMemo(
    () => models.filter((m) => m.is_enabled).length,
    [models]
  );
  const hasMixedStatus = enabledCount > 0 && enabledCount < models.length;
  const filteredModels = useMemo(
    () =>
      models.filter((m) => {
        if (filter === "enabled") return m.is_enabled;
        if (filter === "disabled") return !m.is_enabled;
        return true;
      }),
    [models, filter]
  );

  const pillBg = colors.pill;
  const tileBg = colors.surface;

  const availableModels = useMemo(
    () => availableCache[providerId] || [],
    [availableCache, providerId]
  );
  const trimmedSearch = modelSearch.trim();
  const normalizedSearch = trimmedSearch.toLowerCase();
  const filteredAvailable = useMemo(
    () =>
      normalizedSearch
        ? availableModels.filter(
            (m) =>
              m.id.toLowerCase().includes(normalizedSearch) ||
              (m.display_name || "").toLowerCase().includes(normalizedSearch)
          )
        : availableModels,
    [availableModels, normalizedSearch]
  );
  const visibleAvailable = useMemo(
    () => filteredAvailable.slice(0, 50),
    [filteredAvailable]
  );
  const hasExactMatch = useMemo(
    () => availableModels.some((m) => m.id.toLowerCase() === normalizedSearch),
    [availableModels, normalizedSearch]
  );

  function formatContextLimit(limit: number | null): string | null {
    if (!limit) return null;
    if (limit >= 1_000_000) return `${(limit / 1_000_000).toFixed(limit % 1_000_000 === 0 ? 0 : 1)}M`;
    if (limit >= 1_000) return `${Math.round(limit / 1_000)}K`;
    return String(limit);
  }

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
          <Text style={[styles.heroTitle, { color: colors.text }]}>Models</Text>
          {models.length > 0 ? (
            <View style={styles.chipRow}>
              <View style={[styles.metricChip, { backgroundColor: pillBg }]}>
                <Text style={[styles.metricChipText, { color: colors.textSecondary }]}>
                  {enabledCount}/{models.length} enabled
                </Text>
              </View>
              <View style={[styles.metricChip, { backgroundColor: pillBg }]}>
                <Text style={[styles.metricChipText, { color: colors.textSecondary }]}>
                  {providers.length}{" "}
                  {providers.length === 1 ? "provider" : "providers"}
                </Text>
              </View>
            </View>
          ) : null}
        </View>

        {hasMixedStatus ? (
          <View style={styles.filterWrap}>
            <View style={[styles.segmented, { backgroundColor: tileBg }]}>
              {(["all", "enabled", "disabled"] as const).map((item) => {
                const active = filter === item;
                return (
                  <Pressable
                    key={item}
                    onPress={() => setFilter(item)}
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
                      {item === "all"
                        ? "All"
                        : item === "enabled"
                          ? "Enabled"
                          : "Disabled"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {loading && models.length === 0 ? (
          <SkeletonListCard rows={3} />
        ) : error && models.length === 0 ? (
          <SectionError message={error} onRetry={loadData} />
        ) : models.length === 0 ? (
          <EmptyState
            title="No models registered"
            description={
              providers.length === 0
                ? "Add a provider first before registering models."
                : "Register an upstream model and optional alias."
            }
            actionLabel={providers.length > 0 ? "Register Model" : undefined}
            onAction={providers.length > 0 ? () => setAddOpen(true) : undefined}
          />
        ) : (
          <View style={styles.list}>
            {filteredModels.map((m) => (
              <View
                key={m.id}
                style={[styles.modelCard, { backgroundColor: tileBg }]}
              >
                <View style={styles.topRow}>
                  <View style={styles.titleCol}>
                    <View style={styles.titleRow}>
                      <View
                        style={[
                          styles.statusDot,
                          {
                            backgroundColor: m.is_enabled
                              ? colors.success
                              : colors.textTertiary,
                          },
                        ]}
                      />
                      <Text
                        style={[styles.modelName, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {m.alias || m.upstream_name}
                      </Text>
                    </View>
                    <Text
                      style={[styles.modelSub, { color: colors.textSecondary }]}
                      numberOfLines={1}
                    >
                      {provMap[m.provider_id] || "Provider"}
                      {m.alias ? ` · ${m.upstream_name}` : ""}
                    </Text>
                  </View>

                  <Switch
                    value={m.is_enabled}
                    onValueChange={(next) => toggleModel(m, next)}
                    accessibilityLabel={`Toggle ${m.alias || m.upstream_name}`}
                    trackColor={{ false: colors.separator, true: colors.accent }}
                  />
                </View>

                <View style={styles.bottomRow}>
                  <View style={styles.metaPills}>
                    {m.supports_streaming ? (
                      <View style={[styles.tag, { backgroundColor: colors.card }]}>
                        <Text style={[styles.tagText, { color: colors.textSecondary }]}>
                          Stream
                        </Text>
                      </View>
                    ) : null}
                    {m.supports_multimodal ? (
                      <View style={[styles.tag, { backgroundColor: colors.card }]}>
                        <Text style={[styles.tagText, { color: colors.textSecondary }]}>
                          Vision
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  <Pressable
                    onPress={() => confirmDelete(m)}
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
            ))}
          </View>
        )}
      </ScrollView>

      {/* Register Model Modal */}
      <Modal
        visible={addOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAddOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.backdrop}
          behavior="padding"
        >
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
                Register Model
              </Text>

              <View style={styles.form}>
                <View style={{ gap: spacing.xs + 2 }}>
                  <Text
                    style={[
                      type.caption,
                      { color: colors.textSecondary, fontWeight: "500" },
                    ]}
                  >
                    Provider
                  </Text>
                  <View style={styles.chipsWrap}>
                    {providers.map((p) => {
                      const active = providerId === p.id;
                      return (
                        <Pressable
                          key={p.id}
                          onPress={() => {
                            setProviderId(p.id);
                            setUpstreamName("");
                            setSelectedContextLimit(null);
                            setModelSearch("");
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
                                color: active ? colors.card : colors.textSecondary,
                                fontFamily: active ? fonts.semiBold : fonts.medium,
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

                {/* Searchable Upstream Model Dropdown */}
                <View style={{ gap: 6 }}>
                  <View style={styles.fieldHeaderRow}>
                    <Text
                      style={[
                        type.caption,
                        { color: colors.textSecondary, fontWeight: "500" },
                      ]}
                    >
                      Upstream Model
                    </Text>
                    {providerId ? (
                      <Pressable
                        onPress={() => fetchAvailableModels(providerId, true)}
                        disabled={loadingAvailable}
                        hitSlop={6}
                      >
                        <Text
                          style={[
                            styles.refreshLink,
                            { color: colors.textSecondary },
                          ]}
                        >
                          {loadingAvailable ? "Loading..." : "Refresh list"}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>

                  <Pressable
                    onPress={() => setPickerOpen((prev) => !prev)}
                    style={[
                      styles.dropdownTrigger,
                      {
                        backgroundColor: tileBg,
                        borderColor: pickerOpen ? colors.text : colors.separator,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.dropdownTriggerText,
                        {
                          color: upstreamName ? colors.text : colors.textTertiary,
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {upstreamName || "Search & select model..."}
                    </Text>
                    {loadingAvailable ? (
                      <ActivityIndicator size="small" color={colors.textSecondary} />
                    ) : (
                      <Ionicons
                        name={pickerOpen ? "chevron-up" : "chevron-down"}
                        size={16}
                        color={colors.textTertiary}
                      />
                    )}
                  </Pressable>

                  {pickerOpen ? (
                    <View
                      style={[
                        styles.dropdownPanel,
                        {
                          backgroundColor: tileBg,
                          borderColor: colors.separator,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.searchBox,
                          {
                            backgroundColor: colors.card,
                            borderColor: colors.separator,
                          },
                        ]}
                      >
                        <Ionicons
                          name="search-outline"
                          size={15}
                          color={colors.textTertiary}
                        />
                        <TextInput
                          value={modelSearch}
                          onChangeText={setModelSearch}
                          placeholder="Search or type custom model ID..."
                          placeholderTextColor={colors.textTertiary}
                          autoCapitalize="none"
                          autoCorrect={false}
                          style={[styles.searchInput, { color: colors.text }]}
                        />
                        {modelSearch ? (
                          <Pressable onPress={() => setModelSearch("")} hitSlop={6}>
                            <Ionicons
                              name="close-circle"
                              size={16}
                              color={colors.textTertiary}
                            />
                          </Pressable>
                        ) : null}
                      </View>

                      {availableError ? (
                        <Text
                          style={[
                            type.caption,
                            styles.dropdownHint,
                            { color: colors.textSecondary },
                          ]}
                        >
                          {availableError}. Type a custom model ID above.
                        </Text>
                      ) : null}

                      <ScrollView
                        style={styles.dropdownList}
                        nestedScrollEnabled
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                      >
                        {trimmedSearch && !hasExactMatch ? (
                          <Pressable
                            onPress={() => {
                              setUpstreamName(trimmedSearch);
                              setSelectedContextLimit(null);
                              setPickerOpen(false);
                            }}
                            style={({ pressed }) => [
                              styles.dropdownOption,
                              { opacity: pressed ? 0.65 : 1 },
                            ]}
                          >
                            <Text
                              style={[
                                styles.dropdownOptionTitle,
                                { color: colors.accent },
                              ]}
                              numberOfLines={1}
                            >
                              Use "{trimmedSearch}"
                            </Text>
                          </Pressable>
                        ) : null}

                        {filteredAvailable.length === 0 && !trimmedSearch ? (
                          <Text
                            style={[
                              type.caption,
                              styles.dropdownHint,
                              { color: colors.textSecondary },
                            ]}
                          >
                            {loadingAvailable
                              ? "Fetching models..."
                              : "No models returned. Type a model ID above."}
                          </Text>
                        ) : (
                          <>
                            {visibleAvailable.map((item, idx) => {
                            const selected = upstreamName === item.id;
                            const ctxLabel = formatContextLimit(item.context_limit);
                            return (
                              <Pressable
                                key={item.id}
                                onPress={() => {
                                  setUpstreamName(item.id);
                                  setSelectedContextLimit(item.context_limit);
                                  setModelSearch("");
                                  setPickerOpen(false);
                                }}
                                style={({ pressed }) => [
                                  styles.dropdownOption,
                                  (idx > 0 || (Boolean(trimmedSearch) && !hasExactMatch)) && {
                                    borderTopWidth: StyleSheet.hairlineWidth,
                                    borderTopColor: colors.separator,
                                  },
                                  { opacity: pressed ? 0.65 : 1 },
                                ]}
                              >
                                <View style={{ flex: 1, gap: 1 }}>
                                  <Text
                                    style={[
                                      styles.dropdownOptionTitle,
                                      {
                                        color: colors.text,
                                        fontFamily: selected
                                          ? fonts.semiBold
                                          : fonts.medium,
                                      },
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {item.id}
                                  </Text>
                                  {item.display_name &&
                                  item.display_name !== item.id ? (
                                    <Text
                                      style={[
                                        type.caption,
                                        { color: colors.textSecondary },
                                      ]}
                                      numberOfLines={1}
                                    >
                                      {item.display_name}
                                    </Text>
                                  ) : null}
                                </View>
                                {ctxLabel ? (
                                  <View
                                    style={[
                                      styles.ctxPill,
                                      { backgroundColor: colors.card },
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        styles.ctxPillText,
                                        { color: colors.textSecondary },
                                      ]}
                                    >
                                      {ctxLabel}
                                    </Text>
                                  </View>
                                ) : null}
                              </Pressable>
                            );
                          })}
                            {filteredAvailable.length > visibleAvailable.length ? (
                              <Text
                                style={[
                                  type.caption,
                                  styles.dropdownHint,
                                  { color: colors.textSecondary },
                                ]}
                              >
                                Showing {visibleAvailable.length} of {filteredAvailable.length} models — type to filter
                              </Text>
                            ) : null}
                          </>
                        )}
                      </ScrollView>
                    </View>
                  ) : null}
                </View>
                <Input
                  label="Alias (optional)"
                  value={alias}
                  onChangeText={setAlias}
                  placeholder="e.g. fast-model"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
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
  filterWrap: {
    alignItems: "flex-start",
    marginBottom: spacing.md,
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
  list: {
    gap: spacing.sm + 4,
  },
  modelCard: {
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
  modelName: {
    fontFamily: fonts.semiBold,
    fontSize: 16,
    letterSpacing: -0.2,
    flex: 1,
  },
  modelSub: {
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
    gap: 6,
  },
  tag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm - 2,
  },
  tagText: {
    fontFamily: fonts.medium,
    fontSize: 11,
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
    paddingTop: 84,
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
  fieldHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  refreshLink: {
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  dropdownTrigger: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dropdownTriggerText: {
    fontFamily: fonts.regular,
    fontSize: 15,
    flex: 1,
  },
  dropdownPanel: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.sm,
    gap: spacing.sm,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    minHeight: 38,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 14,
    paddingVertical: 6,
  },
  dropdownList: {
    maxHeight: 200,
  },
  dropdownOption: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    paddingVertical: 9,
    paddingHorizontal: 4,
  },
  dropdownOptionTitle: {
    fontSize: 14,
  },
  dropdownHint: {
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  ctxPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.sm - 2,
  },
  ctxPillText: {
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  sheetActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
});
