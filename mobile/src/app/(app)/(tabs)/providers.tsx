import React, { useCallback, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { cachedApiRequest, invalidateApiCache } from "../../../api/cache";
import { apiRequest } from "../../../api/client";
import { ProviderItem, ProviderKeyItem } from "../../../api/types";
import { Button } from "../../../components/ui/Button";
import { EmptyState } from "../../../components/ui/EmptyState";
import { Input } from "../../../components/ui/Input";
import { SectionError, SkeletonListCard } from "../../../components/ui/Skeleton";
import { useTopBarConfig } from "../../../context/TopBarContext";
import { useToast } from "../../../context/ToastContext";
import { useTheme } from "../../../theme/ThemeContext";
import { fonts, radius, spacing, type } from "../../../theme/tokens";
import { formatAdapter, formatStrategy } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/validation";

export default function ProvidersScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, scheme } = useTheme();
  const { pushToast } = useToast();

  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [keys, setKeys] = useState<ProviderKeyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [pName, setPName] = useState("");
  const [pAdapter, setPAdapter] = useState<"gemini" | "nvidia_nim">("gemini");
  const [creating, setCreating] = useState(false);

  const loadData = useCallback(async (force = false) => {
    try {
      setError(null);
      const [pData, kData] = await Promise.all([
        cachedApiRequest<ProviderItem[]>("/api/admin/providers", { force }),
        cachedApiRequest<ProviderKeyItem[]>("/api/admin/keys", { force }),
      ]);
      setProviders(pData);
      setKeys(kData);
    } catch (err: unknown) {
      const msg = getErrorMessage(err, "Failed to load providers");
      setError(msg);
      pushToast(msg, "error");
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData(true);
    setRefreshing(false);
  };

  async function handleCreate() {
    if (!pName.trim()) {
      pushToast("Enter a provider name", "error");
      return;
    }
    setCreating(true);
    try {
      await apiRequest("/api/admin/providers", {
        method: "POST",
        body: JSON.stringify({ name: pName.trim(), adapter_type: pAdapter }),
      });
      setPName("");
      setModalOpen(false);
      pushToast("Provider added", "success");
      invalidateApiCache("/api/admin/providers");
      invalidateApiCache("/api/admin/analytics");
      loadData(true);
    } catch (err: any) {
      pushToast(err.message || "Failed to create provider", "error");
    } finally {
      setCreating(false);
    }
  }

  useTopBarConfig(
    () => ({
      title: "Providers",
      minimal: true,
      actions: [
        {
          key: "add-provider",
          label: "+ New",
          onPress: () => setModalOpen(true),
        },
      ],
    }),
    []
  );

  const healthyCount = providers.filter(
    (p) => p.is_enabled && p.health_status === "healthy"
  ).length;
  const activeKeyCount = keys.filter((k) => k.status === "active").length;

  const pillBg = colors.pill;
  const tileBg = colors.surface;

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
            Providers
          </Text>
          {providers.length > 0 ? (
            <View style={styles.chipRow}>
              <View style={[styles.metricChip, { backgroundColor: pillBg }]}>
                <Text style={[styles.metricChipText, { color: colors.textSecondary }]}>
                  {healthyCount}/{providers.length} healthy
                </Text>
              </View>
              <View style={[styles.metricChip, { backgroundColor: pillBg }]}>
                <Text style={[styles.metricChipText, { color: colors.textSecondary }]}>
                  {activeKeyCount} active {activeKeyCount === 1 ? "key" : "keys"}
                </Text>
              </View>
            </View>
          ) : null}
        </View>

        {loading && providers.length === 0 ? (
          <SkeletonListCard rows={3} />
        ) : error && providers.length === 0 ? (
          <SectionError message={error} onRetry={loadData} />
        ) : providers.length === 0 ? (
          <EmptyState
            title="No providers configured"
            description="Add a provider to store encrypted upstream API keys."
            actionLabel="Add Provider"
            onAction={() => setModalOpen(true)}
          />
        ) : (
          <View style={styles.cardList}>
            {providers.map((p) => {
              const pKeys = keys.filter((k) => k.provider_id === p.id);
              const dotColor = !p.is_enabled
                ? colors.textTertiary
                : p.health_status === "healthy"
                  ? colors.success
                  : p.health_status === "degraded"
                    ? colors.warning
                    : colors.danger;

              return (
                <Pressable
                  key={p.id}
                  onPress={() => router.push(`/provider/${p.id}`)}
                  style={({ pressed }) => [
                    styles.providerCard,
                    {
                      backgroundColor: tileBg,
                      opacity: pressed ? 0.72 : 1,
                    },
                  ]}
                >
                  <View style={styles.cardTopRow}>
                    <View style={styles.titleWrap}>
                      <View
                        style={[styles.statusDot, { backgroundColor: dotColor }]}
                      />
                      <Text
                        style={[styles.providerName, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {p.name}
                      </Text>
                    </View>

                    <View style={styles.cardRightTop}>
                      <View style={[styles.keyBadge, { backgroundColor: colors.card }]}>
                        <Text
                          style={[styles.keyBadgeText, { color: colors.textSecondary }]}
                        >
                          {pKeys.length} {pKeys.length === 1 ? "key" : "keys"}
                        </Text>
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={16}
                        color={colors.textTertiary}
                      />
                    </View>
                  </View>

                  <View style={styles.cardBottomRow}>
                    <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                      {formatAdapter(p.adapter_type)}
                    </Text>
                    <Text style={[styles.strategyText, { color: colors.textTertiary }]}>
                      {formatStrategy(p.key_selection_strategy)}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Add Provider Bottom Sheet */}
      <Modal
        visible={modalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setModalOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.backdrop}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <Pressable
            style={styles.backdropDismiss}
            onPress={() => setModalOpen(false)}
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
              New Provider
            </Text>

            <View style={styles.form}>
              <Input
                label="Provider Name"
                value={pName}
                onChangeText={setPName}
                placeholder="e.g. Google AI"
              />

              <View style={{ gap: spacing.xs + 2 }}>
                <Text
                  style={[
                    type.caption,
                    { color: colors.textSecondary, fontWeight: "500" },
                  ]}
                >
                  Adapter Type
                </Text>
                <View style={[styles.segmented, { backgroundColor: tileBg }]}>
                  {(
                    [
                      { id: "gemini", label: "Google Gemini" },
                      { id: "nvidia_nim", label: "NVIDIA NIM" },
                    ] as const
                  ).map((opt) => {
                    const active = pAdapter === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => setPAdapter(opt.id)}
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
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.sheetActions}>
                <Button
                  title="Cancel"
                  variant="secondary"
                  size="sm"
                  onPress={() => setModalOpen(false)}
                />
                <Button
                  title="Create"
                  size="sm"
                  loading={creating}
                  onPress={handleCreate}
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
  cardList: {
    gap: spacing.sm + 4,
  },
  providerCard: {
    borderRadius: 18,
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  titleWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  providerName: {
    fontFamily: fonts.semiBold,
    fontSize: 16,
    letterSpacing: -0.2,
    flex: 1,
  },
  cardRightTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  keyBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm - 2,
  },
  keyBadgeText: {
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  cardBottomRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 2,
  },
  metaText: {
    fontFamily: fonts.regular,
    fontSize: 13,
  },
  strategyText: {
    fontFamily: fonts.medium,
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
  segmented: {
    flexDirection: "row",
    borderRadius: radius.md,
    padding: 3,
  },
  segBtn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 8,
    borderRadius: radius.sm + 1,
  },
  segText: {
    fontSize: 13,
  },
  sheetActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
});
