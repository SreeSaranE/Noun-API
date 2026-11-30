import React, { useCallback, useEffect, useState } from "react";
import {
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { apiRequest } from "../../../api/client";
import {
  ApplicationItem,
  OverviewStats,
  ProviderItem,
  ProviderKeyItem,
  UsageResponse,
} from "../../../api/types";
import { Card, SectionLabel } from "../../../components/ui/Card";
import { EmptyState } from "../../../components/ui/EmptyState";
import { MiniChart } from "../../../components/ui/MiniChart";
import { SectionError, SkeletonBox, SkeletonListCard } from "../../../components/ui/Skeleton";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import { useTopBarConfig } from "../../../context/TopBarContext";
import { useToast } from "../../../context/ToastContext";
import { useTheme } from "../../../theme/ThemeContext";
import { radius, spacing, type } from "../../../theme/tokens";

export default function OverviewScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<"usage" | "rate_limits">("usage");
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const [metric, setMetric] = useState<"requests" | "tokens">("requests");

  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [keys, setKeys] = useState<ProviderKeyItem[]>([]);
  const [apps, setApps] = useState<ApplicationItem[]>([]);
  const [loadingStatic, setLoadingStatic] = useState(true);
  const [loadingUsage, setLoadingUsage] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [staticError, setStaticError] = useState<string | null>(null);
  const [usageError, setUsageError] = useState<string | null>(null);

  const loadStatic = useCallback(async () => {
    try {
      setStaticError(null);
      const [ov, provs, pKeys, appList] = await Promise.all([
        apiRequest<OverviewStats>("/api/admin/analytics/overview"),
        apiRequest<ProviderItem[]>("/api/admin/providers"),
        apiRequest<ProviderKeyItem[]>("/api/admin/keys"),
        apiRequest<ApplicationItem[]>("/api/admin/applications"),
      ]);
      setStats(ov);
      setProviders(provs);
      setKeys(pKeys);
      setApps(appList);
    } catch (err: any) {
      const msg = err.message || "Failed to load overview";
      setStaticError(msg);
      pushToast(msg, "error");
    } finally {
      setLoadingStatic(false);
    }
  }, [pushToast]);

  const loadUsage = useCallback(async () => {
    try {
      setUsageError(null);
      const data = await apiRequest<UsageResponse>(
        `/api/admin/analytics/usage?days=${days}`
      );
      setUsage(data);
    } catch (err: any) {
      const msg = err.message || "Failed to load usage";
      setUsageError(msg);
      pushToast(msg, "error");
    } finally {
      setLoadingUsage(false);
    }
  }, [days, pushToast]);

  useEffect(() => {
    loadStatic();
  }, [loadStatic]);

  useEffect(() => {
    loadUsage();
  }, [loadUsage]);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([loadStatic(), loadUsage()]);
    setRefreshing(false);
  };

  const provMap = Object.fromEntries(providers.map((p) => [p.id, p.name]));
  const errorRate =
    stats && stats.total_requests > 0
      ? ((stats.failed_requests / stats.total_requests) * 100).toFixed(1)
      : "0.0";

  const chartData = (usage?.timeseries || []).map((pt) => ({
    bucket: pt.bucket,
    primary: metric === "requests" ? pt.requests : pt.tokens,
    secondary: metric === "requests" ? pt.errors : undefined,
  }));

  useTopBarConfig(
    () => ({
      title: "Overview",
      subtitle: "Usage, tokens, and rate limits",
    }),
    []
  );

  return (
    <View style={[styles.safe, { backgroundColor: colors.grouped }]}>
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
          <View style={styles.controlsRow}>
            <View
              style={[
                styles.segmented,
                { backgroundColor: colors.card, borderColor: colors.separator },
              ]}
            >
              {(["usage", "rate_limits"] as const).map((item) => {
                const active = tab === item;
                return (
                  <Pressable
                    key={item}
                    onPress={() => setTab(item)}
                    style={[
                      styles.segBtn,
                      active && { backgroundColor: colors.surface },
                    ]}
                  >
                    <Text
                      style={[
                        type.caption,
                        {
                          color: active ? colors.accent : colors.textSecondary,
                          fontWeight: "600",
                        },
                      ]}
                    >
                      {item === "usage" ? "Usage" : "Rate Limits"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {tab === "usage" ? (
              <View
                style={[
                  styles.segmented,
                  { backgroundColor: colors.card, borderColor: colors.separator },
                ]}
              >
                {([1, 7, 30] as const).map((d) => {
                  const active = days === d;
                  return (
                    <Pressable
                      key={d}
                      onPress={() => setDays(d)}
                      style={[
                        styles.segBtn,
                        active && { backgroundColor: colors.surface },
                      ]}
                    >
                      <Text
                        style={[
                          type.caption,
                          {
                            color: active ? colors.accent : colors.textSecondary,
                            fontWeight: "600",
                          },
                        ]}
                      >
                        {d === 1 ? "24h" : `${d}d`}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </View>

          {tab === "usage" ? (
            <>
              {staticError && !stats ? (
                <SectionError message={staticError} onRetry={loadStatic} />
              ) : null}
              <View style={styles.kpiGrid}>
                <Card style={styles.kpiCard}>
                  <Text style={[type.caption, { color: colors.textSecondary }]}>
                    Total Requests
                  </Text>
                  {loadingStatic && !stats ? (
                    <>
                      <SkeletonBox width="60%" height={24} style={{ marginVertical: 4 }} />
                      <SkeletonBox width="70%" height={12} />
                    </>
                  ) : (
                    <>
                      <Text style={[type.title, styles.kpiValue, { color: colors.text }]}>
                        {(stats?.total_requests ?? 0).toLocaleString()}
                      </Text>
                      <Text style={[type.caption, { color: colors.textTertiary }]}>
                        {errorRate}% error rate
                      </Text>
                    </>
                  )}
                </Card>

                <Card style={styles.kpiCard}>
                  <Text style={[type.caption, { color: colors.textSecondary }]}>
                    Total Tokens
                  </Text>
                  {loadingStatic && !stats ? (
                    <>
                      <SkeletonBox width="65%" height={24} style={{ marginVertical: 4 }} />
                      <SkeletonBox width="55%" height={12} />
                    </>
                  ) : (
                    <>
                      <Text style={[type.title, styles.kpiValue, { color: colors.text }]}>
                        {(stats?.total_tokens ?? 0).toLocaleString()}
                      </Text>
                      <Text style={[type.caption, { color: colors.textTertiary }]}>
                        Est. ${(stats?.estimated_cost ?? 0).toFixed(4)}
                      </Text>
                    </>
                  )}
                </Card>

                <Card style={styles.kpiCard}>
                  <Text style={[type.caption, { color: colors.textSecondary }]}>
                    Avg Latency
                  </Text>
                  {loadingStatic && !stats ? (
                    <>
                      <SkeletonBox width="55%" height={24} style={{ marginVertical: 4 }} />
                      <SkeletonBox width="60%" height={12} />
                    </>
                  ) : (
                    <>
                      <Text style={[type.title, styles.kpiValue, { color: colors.text }]}>
                        {stats?.avg_latency_ms ?? 0} ms
                      </Text>
                      <Text style={[type.caption, { color: colors.textTertiary }]}>
                        {stats?.active_applications ?? 0} active apps
                      </Text>
                    </>
                  )}
                </Card>

                <Card style={styles.kpiCard}>
                  <Text style={[type.caption, { color: colors.textSecondary }]}>
                    429 Rate Limits
                  </Text>
                  {loadingStatic && !stats ? (
                    <>
                      <SkeletonBox width="45%" height={24} style={{ marginVertical: 4 }} />
                      <SkeletonBox width="60%" height={12} />
                    </>
                  ) : (
                    <>
                      <Text style={[type.title, styles.kpiValue, { color: colors.text }]}>
                        {stats?.rate_limit_events ?? 0}
                      </Text>
                      <Text style={[type.caption, { color: colors.textTertiary }]}>
                        {stats?.active_keys ?? 0} active keys
                      </Text>
                    </>
                  )}
                </Card>
              </View>

              <Card style={styles.chartCard}>
                <View style={styles.chartHeader}>
                  <Text style={[type.rowTitle, { color: colors.text }]}>
                    {metric === "requests" ? "Requests & Errors" : "Token Consumption"}
                  </Text>
                  <View
                    style={[
                      styles.segmented,
                      { backgroundColor: colors.surface, borderColor: colors.separator },
                    ]}
                  >
                    {(["requests", "tokens"] as const).map((m) => {
                      const active = metric === m;
                      return (
                        <Pressable
                          key={m}
                          onPress={() => setMetric(m)}
                          style={[
                            styles.segBtnSm,
                            active && { backgroundColor: colors.card },
                          ]}
                        >
                          <Text
                            style={[
                              type.caption,
                              {
                                fontSize: 12,
                                color: active ? colors.text : colors.textSecondary,
                                fontWeight: "600",
                              },
                            ]}
                          >
                            {m === "requests" ? "Requests" : "Tokens"}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {loadingUsage && !usage ? (
                  <SkeletonBox height={140} />
                ) : usageError && !usage ? (
                  <SectionError message={usageError} onRetry={loadUsage} />
                ) : chartData.length === 0 ? (
                  <EmptyState
                    title="No traffic recorded"
                    description="Send requests through /v1/chat/completions to populate charts."
                  />
                ) : (
                  <MiniChart
                    data={chartData}
                    primaryLabel={metric === "requests" ? "Requests" : "Tokens"}
                    secondaryLabel={metric === "requests" ? "Errors" : undefined}
                  />
                )}
              </Card>

              <SectionLabel>Usage by Model</SectionLabel>
              {loadingUsage && !usage ? (
                <SkeletonListCard rows={3} />
              ) : (
                <Card divided>
                  {(usage?.by_model || []).length === 0 ? (
                    <View style={styles.emptyRow}>
                      <Text style={[type.caption, { color: colors.textSecondary }]}>
                        No model usage recorded in this window.
                      </Text>
                    </View>
                  ) : (
                    (usage?.by_model || []).map((m) => (
                      <View key={m.id} style={styles.listRow}>
                        <View style={styles.listLeft}>
                          <Text style={[type.label, { color: colors.text }]} numberOfLines={1}>
                            {m.label}
                          </Text>
                          <Text style={[type.caption, { color: colors.textSecondary }]}>
                            {m.requests.toLocaleString()} reqs · {m.tokens.toLocaleString()} tok
                          </Text>
                        </View>
                        <Text style={[type.caption, { color: colors.textSecondary }]}>
                          ${m.estimated_cost.toFixed(4)}
                        </Text>
                      </View>
                    ))
                  )}
                </Card>
              )}
            </>
          ) : (
            <>
              <SectionLabel>Upstream Provider Key Quotas</SectionLabel>
              {loadingStatic && keys.length === 0 ? (
                <SkeletonListCard rows={3} />
              ) : (
                <Card divided>
                  {keys.length === 0 ? (
                    <View style={styles.emptyRow}>
                      <Text style={[type.caption, { color: colors.textSecondary }]}>
                        No upstream keys configured.
                      </Text>
                    </View>
                  ) : (
                    keys.map((k) => (
                      <View key={k.id} style={styles.listRow}>
                        <View style={styles.listLeft}>
                          <Text style={[type.label, { color: colors.text }]} numberOfLines={1}>
                            {k.label} ({k.key_hint})
                          </Text>
                          <Text style={[type.caption, { color: colors.textSecondary }]}>
                            {provMap[k.provider_id] || "Provider"} · {k.estimated_tokens.toLocaleString()}
                            {k.manual_quota_limit
                              ? ` / ${k.manual_quota_limit.toLocaleString()}`
                              : " / ∞"}{" "}
                            tok · {k.rate_limit_events} 429s
                          </Text>
                        </View>
                        <StatusBadge status={k.status} />
                      </View>
                    ))
                  )}
                </Card>
              )}

              <SectionLabel>Application Rate Limits</SectionLabel>
              {loadingStatic && apps.length === 0 ? (
                <SkeletonListCard rows={2} />
              ) : (
                <Card divided>
                {apps.length === 0 ? (
                  <View style={styles.emptyRow}>
                    <Text style={[type.caption, { color: colors.textSecondary }]}>
                      No applications registered.
                    </Text>
                  </View>
                ) : (
                  apps.map((a) => (
                    <View key={a.id} style={styles.listRow}>
                      <View style={styles.listLeft}>
                        <Text style={[type.label, { color: colors.text }]} numberOfLines={1}>
                          {a.name}
                        </Text>
                        <Text style={[type.caption, { color: colors.textSecondary }]}>
                          RPM: {a.rpm_limit ?? "∞"} · RPD: {a.rpd_limit ?? "∞"} · TPD:{" "}
                          {a.tpd_limit ? a.tpd_limit.toLocaleString() : "∞"} · Conc:{" "}
                          {a.max_concurrent ?? "∞"}
                        </Text>
                      </View>
                      <StatusBadge status={a.is_active ? "active" : "disabled"} />
                    </View>
                  ))
                )}
                </Card>
              )}
            </>
          )}
        </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  headerLogo: { width: 28, height: 28, borderRadius: 7 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  gearBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  scroll: { padding: spacing.md, paddingBottom: spacing.xl * 2 },
  controlsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  segmented: {
    flexDirection: "row",
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 2,
  },
  segBtn: {
    paddingHorizontal: spacing.sm + 4,
    paddingVertical: 6,
    borderRadius: radius.sm - 2,
  },
  segBtnSm: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.sm - 2,
  },
  kpiGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm + 4,
    marginBottom: spacing.md,
  },
  kpiCard: {
    width: "48%",
    flexGrow: 1,
    padding: spacing.md,
  },
  kpiValue: {
    fontSize: 22,
    marginTop: 4,
    marginBottom: 2,
  },
  chartCard: {
    padding: spacing.md,
  },
  chartHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
  },
  listLeft: {
    flex: 1,
    gap: 2,
  },
  emptyRow: {
    padding: spacing.md,
    alignItems: "center",
  },
});
