import React, { useCallback, useEffect, useState } from "react";
import {
  AppState,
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
import * as Clipboard from "expo-clipboard";
import Ionicons from "@expo/vector-icons/Ionicons";
import { cachedApiRequest, invalidateApiCache } from "../../../api/cache";
import { apiRequest } from "../../../api/client";
import { ApplicationItem } from "../../../api/types";
import { Button } from "../../../components/ui/Button";
import { EmptyState } from "../../../components/ui/EmptyState";
import { Input } from "../../../components/ui/Input";
import { SectionError, SkeletonListCard } from "../../../components/ui/Skeleton";
import { useTopBarConfig } from "../../../context/TopBarContext";
import { useToast } from "../../../context/ToastContext";
import { useTheme } from "../../../theme/ThemeContext";
import { fonts, radius, spacing, type } from "../../../theme/tokens";
import { formatCompact, formatKeyTimestamp } from "../../../utils/format";
import { getErrorMessage, parseOptionalPositiveInt } from "../../../utils/validation";

function summarizeLimit(app: ApplicationItem): string {
  if (app.rpm_limit !== null) return `${app.rpm_limit} RPM`;
  if (app.rpd_limit !== null) return `${app.rpd_limit} RPD`;
  if (app.tpd_limit !== null) return `${formatCompact(app.tpd_limit)} TPD`;
  if (app.max_concurrent !== null) return `${app.max_concurrent} conc`;
  return "Unlimited";
}

export default function ApplicationsScreen() {
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const { pushToast } = useToast();

  const [apps, setApps] = useState<ApplicationItem[]>([]);
  const [filter, setFilter] = useState<"all" | "active" | "disabled">("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newSecretKey, setNewSecretKey] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [rpmLimit, setRpmLimit] = useState("");
  const [creating, setCreating] = useState(false);

  const loadApps = useCallback(async (force = false) => {
    try {
      setError(null);
      const data = await cachedApiRequest<ApplicationItem[]>("/api/admin/applications", {
        force,
      });
      setApps(data);
    } catch (err: unknown) {
      const msg = getErrorMessage(err, "Failed to load applications");
      setError(msg);
      pushToast(msg, "error");
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useFocusEffect(
    useCallback(() => {
      loadApps();
      return () => {
        setNewSecretKey(null);
      };
    }, [loadApps])
  );

  useEffect(() => {
    if (!newSecretKey) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") {
        setNewSecretKey(null);
      }
    });
    return () => sub.remove();
  }, [newSecretKey]);

  const insets = useSafeAreaInsets();

  const onRefresh = async () => {
    setRefreshing(true);
    await loadApps(true);
    setRefreshing(false);
  };

  async function handleCreate() {
    if (!name.trim()) {
      pushToast("Enter an application name", "error");
      return;
    }
    const parsedRpm = parseOptionalPositiveInt(rpmLimit, "RPM Limit");
    if (parsedRpm.error) {
      pushToast(parsedRpm.error, "error");
      return;
    }
    setCreating(true);
    try {
      const created = await apiRequest<ApplicationItem & { generated_api_key: string }>(
        "/api/admin/applications",
        {
          method: "POST",
          body: JSON.stringify({
            name: name.trim(),
            description: description.trim() || null,
            rpm_limit: parsedRpm.value,
            initial_key_label: formatKeyTimestamp(),
          }),
        }
      );
      setNewSecretKey(created.generated_api_key);
      setName("");
      setDescription("");
      setRpmLimit("");
      setModalOpen(false);
      pushToast("Application created", "success");
      invalidateApiCache("/api/admin/applications");
      invalidateApiCache("/api/admin/analytics");
      loadApps(true);
    } catch (err: unknown) {
      pushToast(getErrorMessage(err, "Failed to create application"), "error");
    } finally {
      setCreating(false);
    }
  }

  async function copySecret() {
    if (!newSecretKey) return;
    try {
      await Clipboard.setStringAsync(newSecretKey);
      pushToast("API key copied to clipboard", "success");
    } catch {
      pushToast("Failed to copy key", "error");
    }
  }

  useTopBarConfig(
    () => ({
      title: "Applications",
      minimal: true,
      actions: [
        {
          key: "create-app",
          label: "+ New",
          onPress: () => setModalOpen(true),
        },
      ],
    }),
    []
  );

  const activeCount = apps.filter((a) => a.is_active).length;
  const totalActiveKeys = apps.reduce(
    (sum, a) => sum + a.keys.filter((k) => k.is_active).length,
    0
  );
  const totalRequests = apps.reduce((sum, a) => sum + a.total_requests, 0);
  const hasMixedStatus = activeCount > 0 && activeCount < apps.length;

  const filteredApps = apps.filter((a) => {
    if (filter === "active") return a.is_active;
    if (filter === "disabled") return !a.is_active;
    return true;
  });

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
            Applications
          </Text>
          {apps.length > 0 ? (
            <View style={styles.chipRow}>
              <View style={[styles.metricChip, { backgroundColor: pillBg }]}>
                <Text style={[styles.metricChipText, { color: colors.textSecondary }]}>
                  {activeCount} active
                </Text>
              </View>
              <View style={[styles.metricChip, { backgroundColor: pillBg }]}>
                <Text style={[styles.metricChipText, { color: colors.textSecondary }]}>
                  {totalActiveKeys} {totalActiveKeys === 1 ? "key" : "keys"}
                </Text>
              </View>
              <View style={[styles.metricChip, { backgroundColor: pillBg }]}>
                <Text style={[styles.metricChipText, { color: colors.textSecondary }]}>
                  {formatCompact(totalRequests)} reqs
                </Text>
              </View>
            </View>
          ) : null}
        </View>

        {/* One-time Created Secret Key Banner */}
        {newSecretKey ? (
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
              <Pressable onPress={() => setNewSecretKey(null)} hitSlop={8}>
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
              {newSecretKey}
            </Text>
            <Button title="Copy Key" variant="secondary" size="sm" onPress={copySecret} />
          </View>
        ) : null}

        {/* Filter Pills (shown only when both active & disabled apps exist) */}
        {hasMixedStatus ? (
          <View style={styles.filterWrap}>
            <View style={[styles.segmented, { backgroundColor: tileBg }]}>
              {(["all", "active", "disabled"] as const).map((item) => {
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
                        : item === "active"
                          ? "Active"
                          : "Disabled"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {/* Applications List */}
        {loading && apps.length === 0 ? (
          <SkeletonListCard rows={3} />
        ) : error && apps.length === 0 ? (
          <SectionError message={error} onRetry={loadApps} />
        ) : apps.length === 0 ? (
          <EmptyState
            title="No applications registered"
            description="Create an application to generate an am_ client API key."
            actionLabel="Create Application"
            onAction={() => setModalOpen(true)}
          />
        ) : (
          <View style={styles.cardList}>
            {filteredApps.map((app) => {
              const appActiveKeys = app.keys.filter((k) => k.is_active).length;
              return (
                <Pressable
                  key={app.id}
                  onPress={() => router.push(`/app/${app.id}`)}
                  style={({ pressed }) => [
                    styles.appCard,
                    {
                      backgroundColor: tileBg,
                      opacity: pressed ? 0.72 : 1,
                    },
                  ]}
                >
                  <View style={styles.cardTopRow}>
                    <View style={styles.titleWrap}>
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
                      <Text
                        style={[styles.appName, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {app.name}
                      </Text>
                    </View>

                    <View style={styles.cardRightTop}>
                      <View style={[styles.keyBadge, { backgroundColor: colors.card }]}>
                        <Text
                          style={[styles.keyBadgeText, { color: colors.textSecondary }]}
                        >
                          {appActiveKeys} {appActiveKeys === 1 ? "key" : "keys"}
                        </Text>
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={16}
                        color={colors.textTertiary}
                      />
                    </View>
                  </View>

                  {app.description ? (
                    <Text
                      style={[styles.appDesc, { color: colors.textSecondary }]}
                      numberOfLines={1}
                    >
                      {app.description}
                    </Text>
                  ) : null}

                  <View style={styles.cardBottomRow}>
                    <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                      {formatCompact(app.total_requests)} reqs ·{" "}
                      {formatCompact(app.total_tokens)} tok
                    </Text>
                    <Text style={[styles.limitText, { color: colors.textTertiary }]}>
                      {summarizeLimit(app)}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Create Application Bottom Sheet */}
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
            style={StyleSheet.absoluteFill}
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
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={[styles.sheetTitle, { color: colors.text }]}>
                New Application
              </Text>
              <View style={styles.form}>
                <Input
                  label="Application Name"
                  value={name}
                  onChangeText={setName}
                  placeholder="e.g. Mobile Assistant"
                />
                <Input
                  label="Description (optional)"
                  value={description}
                  onChangeText={setDescription}
                  placeholder="Short description"
                />
                <Input
                  label="RPM Limit (optional)"
                  value={rpmLimit}
                  onChangeText={setRpmLimit}
                  placeholder="Unlimited"
                  keyboardType="numeric"
                />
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
            </ScrollView>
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
  cardList: {
    gap: spacing.sm + 4,
  },
  appCard: {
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
  appName: {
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
  appDesc: {
    fontFamily: fonts.regular,
    fontSize: 13,
    marginLeft: 16,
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
  limitText: {
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
    justifyContent: "flex-end",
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
  sheetActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
});
