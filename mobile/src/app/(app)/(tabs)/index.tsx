import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { apiRequest } from "../../../api/client";
import {
  ApplicationItem,
  BreakdownItem,
  OverviewStats,
  ProviderItem,
  ProviderKeyItem,
  UsageResponse,
} from "../../../api/types";
import { EmptyState } from "../../../components/ui/EmptyState";
import { MiniChart } from "../../../components/ui/MiniChart";
import { SectionError, SkeletonBox, SkeletonListCard } from "../../../components/ui/Skeleton";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import { useAuth } from "../../../context/AuthContext";
import { useTopBarConfig } from "../../../context/TopBarContext";
import { useToast } from "../../../context/ToastContext";
import { useTheme } from "../../../theme/ThemeContext";
import { fonts, radius, spacing, type } from "../../../theme/tokens";

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function getDisplayName(email?: string | null): string {
  if (!email) return "Admin";
  const local = email.split("@")[0]?.trim();
  if (!local) return "Admin";
  const first = local.split(/[._-]/)[0] || local;
  return first.charAt(0).toUpperCase() + first.slice(1);
}

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

type BreakdownTab = "model" | "provider" | "application" | "key";

const BREAKDOWN_TABS: { key: BreakdownTab; label: string }[] = [
  { key: "model", label: "Model" },
  { key: "provider", label: "Provider" },
  { key: "application", label: "App" },
  { key: "key", label: "Key" },
];

export default function OverviewScreen() {
  const { colors, scheme } = useTheme();
  const { user } = useAuth();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<"usage" | "rate_limits">("usage");
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const [metric, setMetric] = useState<"requests" | "tokens">("requests");
  const [breakdownBy, setBreakdownBy] = useState<BreakdownTab>("model");

  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [keys, setKeys] = useState<ProviderKeyItem[]>([]);
  const [apps, setApps] = useState<ApplicationItem[]>([]);
  const [loadingStatic, setLoadingStatic] = useState(true);
  const [loadingUsage, setLoadingUsage] = useState(true);
  const [fetchingUsage, setFetchingUsage] = useState(false);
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
      setFetchingUsage(true);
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
      setFetchingUsage(false);
    }
  }, [days, pushToast]);

  useEffect(() => {
    loadStatic();
  }, [loadStatic]);

  useEffect(() => {
    loadUsage();
  }, [loadUsage]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([loadStatic(), loadUsage()]);
    setRefreshing(false);
  }, [loadStatic, loadUsage]);

  const provMap = Object.fromEntries(providers.map((p) => [p.id, p.name]));

  const totalRequests = stats?.total_requests ?? 0;
  const failedRequests = stats?.failed_requests ?? 0;
  const successRateNum =
    totalRequests > 0
      ? Math.max(0, Math.min(100, ((totalRequests - failedRequests) / totalRequests) * 100))
      : 100;
  const successRateLabel =
    totalRequests > 0
      ? successRateNum >= 99.95
        ? "100%"
        : `${successRateNum.toFixed(successRateNum < 10 ? 1 : 0)}%`
      : "100%";
  const errorRate =
    totalRequests > 0 ? ((failedRequests / totalRequests) * 100).toFixed(1) : "0.0";

  const totalKeys = keys.length;
  const activeKeys = stats?.active_keys ?? 0;

  const isHealthy =
    !staticError &&
    (totalKeys === 0 || activeKeys > 0) &&
    successRateNum >= 90;

  const gatewayStatusLabel = staticError
    ? "Offline"
    : !isHealthy
      ? "Degraded"
      : "Gateway";
  const gatewayStatusColor = staticError
    ? colors.danger
    : !isHealthy
      ? colors.warning
      : colors.success;

  const chartData = (usage?.timeseries || []).map((pt) => ({
    bucket: pt.bucket,
    primary: metric === "requests" ? pt.requests : pt.tokens,
    secondary: metric === "requests" ? pt.errors : undefined,
  }));

  useTopBarConfig(
    () => ({
      title: "Dashboard",
      minimal: true,
      statusLabel: gatewayStatusLabel,
      statusColor: gatewayStatusColor,
      onStatusPress: onRefresh,
    }),
    [gatewayStatusLabel, gatewayStatusColor, onRefresh]
  );

  const greeting = getGreeting();
  const displayName = getDisplayName(user?.email);

  const fillBg =
    scheme === "dark" ? "rgba(250, 204, 21, 0.24)" : "#FDE047";

  const pillBg = scheme === "dark" ? "#222227" : "#EFEFF1";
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
        {/* Hero Greeting */}
        <View style={styles.heroHeader}>
          <Text style={[styles.greetingText, { color: colors.text }]}>
            {greeting},{"\n"}
            {displayName}
          </Text>
        </View>

        {staticError && !stats ? (
          <View style={styles.errorWrap}>
            <SectionError message={staticError} onRetry={loadStatic} />
          </View>
        ) : null}

        {/* Giant Editorial Hero Metric + Summary Pills (inspired by 2.jpg) */}
        <View style={styles.heroMetricBlock}>
          {loadingStatic && !stats ? (
            <>
              <SkeletonBox width={180} height={64} style={{ marginBottom: 14 }} />
              <View style={styles.chipRow}>
                <SkeletonBox width={96} height={24} />
                <SkeletonBox width={96} height={24} />
              </View>
            </>
          ) : (
            <>
              <View style={styles.heroMetricRow}>
                <Text style={[styles.heroNumber, { color: colors.text }]}>
                  {successRateLabel}
                </Text>
                <View style={styles.trendWrap}>
                  <Ionicons
                    name={successRateNum >= 95 ? "caret-up" : "caret-down"}
                    size={16}
                    color={successRateNum >= 95 ? colors.text : colors.danger}
                  />
                  <Text style={[styles.trendCaption, { color: colors.textTertiary }]}>
                    success
                  </Text>
                </View>
              </View>

              <View style={styles.chipRow}>
                <View style={[styles.metricChip, { backgroundColor: pillBg }]}>
                  <Text style={[styles.metricChipText, { color: colors.textSecondary }]}>
                    {formatCompact(totalRequests)} Requests
                  </Text>
                </View>
                <View style={[styles.metricChip, { backgroundColor: pillBg }]}>
                  <Text style={[styles.metricChipText, { color: colors.textSecondary }]}>
                    {formatCompact(stats?.total_tokens ?? 0)} Tokens
                  </Text>
                </View>
                <View style={[styles.metricChip, { backgroundColor: pillBg }]}>
                  <Text style={[styles.metricChipText, { color: colors.textSecondary }]}>
                    ${(stats?.estimated_cost ?? 0).toFixed(4)}
                  </Text>
                </View>
              </View>
            </>
          )}
        </View>

        {/* 2-Column Bento Metric Tiles (inspired by 2.jpg Solenergi / Bilbatteri) */}
        <View style={styles.bentoRow}>
          <View style={[styles.bentoTile, { backgroundColor: tileBg }]}>
            <View style={styles.tileTopRow}>
              <Text style={[styles.tileTitle, { color: colors.text }]}>
                Latency
              </Text>
            </View>

            <View style={styles.bentoBottom}>
              {loadingStatic && !stats ? (
                <SkeletonBox width={76} height={28} />
              ) : (
                <Text
                  style={[styles.bentoValue, { color: colors.text }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {stats?.avg_latency_ms ?? 0}ms.
                </Text>
              )}
            </View>
          </View>

          <View style={[styles.bentoTile, { backgroundColor: tileBg }]}>
            <View style={styles.tileTopRow}>
              <Text style={[styles.tileTitle, { color: colors.text }]}>
                Rate limits
              </Text>
            </View>

            <View style={styles.bentoBottom}>
              {loadingStatic && !stats ? (
                <SkeletonBox width={64} height={28} />
              ) : (
                <Text
                  style={[styles.bentoValue, { color: colors.text }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {stats?.rate_limit_events ?? 0}{" "}
                  <Text style={[styles.bentoUnit, { color: colors.textSecondary }]}>
                    429s
                  </Text>
                </Text>
              )}
            </View>
          </View>
        </View>

        {/* Clean Gateway Status Card (inspired by 1.jpg Machine Status) */}
        <View
          style={[
            styles.statusCard,
            {
              backgroundColor: colors.card,
              borderColor: colors.separator,
            },
          ]}
        >
          <Text style={[styles.statusCardTitle, { color: colors.text }]}>
            Gateway Status
          </Text>

          <View style={styles.kvRow}>
            <Text style={[styles.kvKey, { color: colors.text }]}>Error rate</Text>
            <Text style={[styles.kvVal, { color: colors.textSecondary }]}>
              {errorRate}%
            </Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={[styles.kvKey, { color: colors.text }]}>Active providers</Text>
            <Text style={[styles.kvVal, { color: colors.textSecondary }]}>
              {stats?.active_providers ?? 0}
            </Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={[styles.kvKey, { color: colors.text }]}>Active applications</Text>
            <Text style={[styles.kvVal, { color: colors.textSecondary }]}>
              {stats?.active_applications ?? 0}
            </Text>
          </View>
        </View>

        {/* Minimal Section Controls */}
        <View style={styles.controlsRow}>
          <View style={[styles.segmented, { backgroundColor: tileBg }]}>
            {(["usage", "rate_limits"] as const).map((item) => {
              const active = tab === item;
              return (
                <Pressable
                  key={item}
                  onPress={() => setTab(item)}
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
                    {item === "usage" ? "Usage" : "Rate Limits"}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {tab === "usage" ? (
            <View style={styles.windowControls}>
              {fetchingUsage && usage ? (
                <ActivityIndicator size="small" color={colors.textSecondary} />
              ) : null}
              <View style={[styles.segmented, { backgroundColor: tileBg }]}>
                {([1, 7, 30] as const).map((d) => {
                  const active = days === d;
                  return (
                    <Pressable
                      key={d}
                      onPress={() => setDays(d)}
                      style={[
                        styles.segBtnSm,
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
                        {d === 1 ? "24h" : `${d}d`}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </View>

        {tab === "usage" ? (
          <>
            {/* Traffic Chart Card */}
            <View style={[styles.sectionCard, { backgroundColor: tileBg }]}>
              <View style={styles.chartHeader}>
                <Text style={[styles.sectionCardTitle, { color: colors.text }]}>
                  {metric === "requests" ? "Requests & Errors." : "Token Usage."}
                </Text>
                <View style={[styles.segmented, { backgroundColor: colors.card }]}>
                  {(["requests", "tokens"] as const).map((m) => {
                    const active = metric === m;
                    return (
                      <Pressable
                        key={m}
                        onPress={() => setMetric(m)}
                        style={[
                          styles.segBtnSm,
                          active && { backgroundColor: tileBg },
                        ]}
                      >
                        <Text
                          style={[
                            styles.segTextSm,
                            {
                              color: active ? colors.text : colors.textSecondary,
                              fontFamily: active ? fonts.semiBold : fonts.medium,
                            },
                          ]}
                        >
                          {m === "requests" ? "Reqs" : "Tokens"}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {loadingUsage && !usage ? (
                <SkeletonBox height={148} />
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
            </View>

            {/* Tabbed Usage Breakdown */}
            <View style={[styles.sectionCard, { backgroundColor: tileBg }]}>
              <View style={styles.breakdownHeader}>
                <Text style={[styles.sectionCardTitle, { color: colors.text }]}>
                  Breakdown.
                </Text>
                <View style={[styles.segmented, { backgroundColor: colors.card }]}>
                  {BREAKDOWN_TABS.map((b) => {
                    const active = breakdownBy === b.key;
                    return (
                      <Pressable
                        key={b.key}
                        onPress={() => setBreakdownBy(b.key)}
                        style={[
                          styles.segBtnSm,
                          active && { backgroundColor: tileBg },
                        ]}
                      >
                        <Text
                          style={[
                            styles.segTextSm,
                            {
                              color: active ? colors.text : colors.textSecondary,
                              fontFamily: active ? fonts.semiBold : fonts.medium,
                            },
                          ]}
                        >
                          {b.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {loadingUsage && !usage ? (
                <SkeletonListCard rows={3} />
              ) : (() => {
                const items: BreakdownItem[] =
                  breakdownBy === "model"
                    ? usage?.by_model || []
                    : breakdownBy === "provider"
                      ? usage?.by_provider || []
                      : breakdownBy === "application"
                        ? usage?.by_application || []
                        : usage?.by_key || [];

                if (items.length === 0) {
                  return (
                    <View style={styles.emptyRow}>
                      <Text style={[type.caption, { color: colors.textSecondary }]}>
                        No usage recorded in this window.
                      </Text>
                    </View>
                  );
                }

                return items.map((item, idx) => (
                  <View
                    key={item.id}
                    style={[
                      styles.breakdownRow,
                      idx > 0 && {
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderTopColor: colors.separator,
                      },
                    ]}
                  >
                    <View style={styles.listLeft}>
                      <Text
                        style={[styles.listTitle, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {item.label}
                      </Text>
                      <Text style={[type.caption, { color: colors.textSecondary }]}>
                        {item.requests.toLocaleString()} reqs
                        {item.errors > 0 ? ` · ${item.errors} err` : ""}
                      </Text>
                    </View>
                    <View style={styles.listRightCol}>
                      <Text style={[styles.listRightVal, { color: colors.text }]}>
                        {formatCompact(item.tokens)} tok
                      </Text>
                      {item.estimated_cost > 0 ? (
                        <Text style={[type.caption, { color: colors.textTertiary }]}>
                          ${item.estimated_cost.toFixed(4)}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                ));
              })()}
            </View>
          </>
        ) : (
          <>
            {/* Upstream Provider Key Quotas */}
            <Text style={[styles.blockLabel, { color: colors.textTertiary }]}>
              Key quotas
            </Text>
            {loadingStatic && keys.length === 0 ? (
              <SkeletonListCard rows={3} />
            ) : (
              <View style={[styles.listCard, { backgroundColor: tileBg }]}>
                {keys.length === 0 ? (
                  <View style={styles.emptyRow}>
                    <Text style={[type.caption, { color: colors.textSecondary }]}>
                      No upstream keys configured.
                    </Text>
                  </View>
                ) : (
                  keys.map((k, idx) => {
                    const quotaRatio =
                      k.manual_quota_limit && k.manual_quota_limit > 0
                        ? Math.min(1, k.estimated_tokens / k.manual_quota_limit)
                        : null;
                    return (
                      <View
                        key={k.id}
                        style={[
                          styles.listRowCol,
                          idx > 0 && {
                            borderTopWidth: StyleSheet.hairlineWidth,
                            borderTopColor: colors.separator,
                          },
                        ]}
                      >
                        <View style={styles.listRowTop}>
                          <View style={styles.listLeft}>
                            <Text
                              style={[styles.listTitle, { color: colors.text }]}
                              numberOfLines={1}
                            >
                              {k.label}
                            </Text>
                            <Text style={[type.caption, { color: colors.textSecondary }]}>
                              {provMap[k.provider_id] || "Provider"} ·{" "}
                              {k.manual_quota_limit
                                ? `${formatCompact(k.estimated_tokens)} / ${formatCompact(k.manual_quota_limit)} tok`
                                : "No quota limit"}
                              {k.rate_limit_events > 0
                                ? ` · ${k.rate_limit_events} 429s`
                                : ""}
                            </Text>
                          </View>
                          <StatusBadge status={k.status} />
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
                      </View>
                    );
                  })
                )}
              </View>
            )}

            {/* Application Rate Limits */}
            <Text style={[styles.blockLabel, { color: colors.textTertiary }]}>
              Application limits
            </Text>
            {loadingStatic && apps.length === 0 ? (
              <SkeletonListCard rows={2} />
            ) : (
              <View style={[styles.listCard, { backgroundColor: tileBg }]}>
                {apps.length === 0 ? (
                  <View style={styles.emptyRow}>
                    <Text style={[type.caption, { color: colors.textSecondary }]}>
                      No applications registered.
                    </Text>
                  </View>
                ) : (
                  apps.map((a, idx) => {
                    const configuredLimits: string[] = [];
                    if (a.rpm_limit !== null) configuredLimits.push(`${a.rpm_limit} RPM`);
                    if (a.rpd_limit !== null) configuredLimits.push(`${a.rpd_limit} RPD`);
                    if (a.tpd_limit !== null) {
                      configuredLimits.push(`${formatCompact(a.tpd_limit)} TPD`);
                    }
                    if (a.max_concurrent !== null) {
                      configuredLimits.push(`${a.max_concurrent} conc`);
                    }
                    return (
                      <View
                        key={a.id}
                        style={[
                          styles.listRow,
                          idx > 0 && {
                            borderTopWidth: StyleSheet.hairlineWidth,
                            borderTopColor: colors.separator,
                          },
                        ]}
                      >
                        <View style={styles.listLeft}>
                          <Text
                            style={[styles.listTitle, { color: colors.text }]}
                            numberOfLines={1}
                          >
                            {a.name}
                          </Text>
                          <Text style={[type.caption, { color: colors.textSecondary }]}>
                            {configuredLimits.length > 0
                              ? configuredLimits.join(" · ")
                              : "Unlimited"}
                          </Text>
                        </View>
                        <StatusBadge status={a.is_active ? "active" : "disabled"} />
                      </View>
                    );
                  })
                )}
              </View>
            )}
          </>
        )}
      </ScrollView>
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
  greetingText: {
    fontFamily: fonts.semiBold,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.8,
  },
  errorWrap: {
    marginBottom: spacing.md,
  },
  heroMetricBlock: {
    marginBottom: spacing.lg,
  },
  heroMetricRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
  },
  heroNumber: {
    fontFamily: fonts.regular,
    fontSize: 64,
    lineHeight: 72,
    letterSpacing: -2.5,
  },
  trendWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 8,
  },
  trendCaption: {
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs + 2,
    marginTop: spacing.sm,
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
  tileTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.xs,
  },
  tileTitle: {
    fontFamily: fonts.medium,
    fontSize: 14,
    letterSpacing: -0.1,
  },
  tileBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm - 2,
  },
  tileBadgeText: {
    fontFamily: fonts.medium,
    fontSize: 11,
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
    minHeight: 132,
    justifyContent: "space-between",
  },
  bentoBottom: {
    marginTop: spacing.lg,
  },
  bentoValue: {
    fontFamily: fonts.regular,
    fontSize: 28,
    letterSpacing: -0.8,
  },
  bentoUnit: {
    fontFamily: fonts.regular,
    fontSize: 14,
    letterSpacing: 0,
  },
  statusCard: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md + 2,
    marginBottom: spacing.lg,
  },
  statusCardTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 17,
    letterSpacing: -0.3,
    marginBottom: spacing.sm + 2,
  },
  kvRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 5,
  },
  kvKey: {
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  kvVal: {
    fontFamily: fonts.medium,
    fontSize: 14,
  },
  controlsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  windowControls: {
    flexDirection: "row",
    alignItems: "center",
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
  segBtnSm: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  segText: {
    fontSize: 13,
  },
  segTextSm: {
    fontSize: 12,
  },
  sectionCard: {
    borderRadius: 18,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  sectionCardTitle: {
    fontFamily: fonts.medium,
    fontSize: 15,
    letterSpacing: -0.2,
  },
  chartHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  breakdownHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  breakdownRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingVertical: spacing.sm + 4,
  },
  listRightCol: {
    alignItems: "flex-end",
    gap: 2,
  },
  blockLabel: {
    fontFamily: fonts.medium,
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
    marginLeft: 2,
  },
  listCard: {
    borderRadius: 18,
    overflow: "hidden",
    marginBottom: spacing.md,
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 5,
  },
  listRowCol: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 5,
    gap: spacing.sm,
  },
  listRowTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  listLeft: {
    flex: 1,
    gap: 2,
  },
  listTitle: {
    fontFamily: fonts.medium,
    fontSize: 14,
  },
  listRightVal: {
    fontFamily: fonts.medium,
    fontSize: 13,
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
  emptyRow: {
    padding: spacing.md,
    alignItems: "center",
  },
});
