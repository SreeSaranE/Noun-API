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
import { apiRequest } from "../../api/client";
import { BreakdownItem, UsageResponse } from "../../api/types";
import { Card, SectionLabel } from "../../components/ui/Card";
import { MiniChart } from "../../components/ui/MiniChart";
import { SectionError, SkeletonBox, SkeletonListCard } from "../../components/ui/Skeleton";
import { useTopBarConfig } from "../../context/TopBarContext";
import { useToast } from "../../context/ToastContext";
import { useTheme } from "../../theme/ThemeContext";
import { radius, spacing, type } from "../../theme/tokens";

function BreakdownCard({ title, items }: { title: string; items: BreakdownItem[] }) {
  const { colors } = useTheme();

  if (items.length === 0) return null;

  return (
    <>
      <SectionLabel>{title}</SectionLabel>
      <Card divided>
        {items.map((item) => (
          <View key={item.id} style={styles.breakdownRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[type.rowTitle, { color: colors.text }]} numberOfLines={1}>
                {item.label}
              </Text>
              <Text style={[type.caption, { color: colors.textSecondary }]}>
                {item.requests.toLocaleString()} req · {item.tokens.toLocaleString()} tok
                {item.errors > 0 ? ` · ${item.errors} err` : ""}
              </Text>
            </View>
            <Text style={[type.caption, { color: colors.textSecondary, fontWeight: "600" }]}>
              ${item.estimated_cost.toFixed(4)}
            </Text>
          </View>
        ))}
      </Card>
    </>
  );
}

export default function AnalyticsScreen() {
  const { colors } = useTheme();
  const { pushToast } = useToast();

  const [days, setDays] = useState<1 | 7 | 30>(7);
  const [metric, setMetric] = useState<"requests" | "tokens">("requests");
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadUsage = useCallback(async () => {
    try {
      setFetching(true);
      setError(null);
      const data = await apiRequest<UsageResponse>(`/api/admin/analytics/usage?days=${days}`);
      setUsage(data);
    } catch (err: any) {
      const msg = err.message || "Failed to load analytics";
      setError(msg);
      pushToast(msg, "error");
    } finally {
      setLoading(false);
      setFetching(false);
    }
  }, [days, pushToast]);

  useEffect(() => {
    loadUsage();
  }, [loadUsage]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadUsage();
    setRefreshing(false);
  };

  const chartPoints = (usage?.timeseries || []).map((pt) => ({
    bucket: pt.bucket,
    primary: metric === "requests" ? pt.requests : pt.tokens,
    secondary: metric === "requests" ? pt.errors : undefined,
  }));

  useTopBarConfig(
    () => ({
      title: "Analytics",
      subtitle: "Usage breakdown and timeseries",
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
            {([1, 7, 30] as const).map((d) => {
              const active = days === d;
              return (
                <Pressable
                  key={d}
                  onPress={() => setDays(d)}
                  style={[styles.segBtn, active && { backgroundColor: colors.surface }]}
                >
                  <Text
                    style={[
                      type.caption,
                      { color: active ? colors.accent : colors.textSecondary, fontWeight: "600" },
                    ]}
                  >
                    {d}d
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {fetching && usage ? (
            <ActivityIndicator size="small" color={colors.textSecondary} />
          ) : null}

          <View
            style={[
              styles.segmented,
              { backgroundColor: colors.card, borderColor: colors.separator },
            ]}
          >
            {(["requests", "tokens"] as const).map((m) => {
              const active = metric === m;
              return (
                <Pressable
                  key={m}
                  onPress={() => setMetric(m)}
                  style={[styles.segBtn, active && { backgroundColor: colors.surface }]}
                >
                  <Text
                    style={[
                      type.caption,
                      {
                        color: active ? colors.accent : colors.textSecondary,
                        fontWeight: "600",
                        textTransform: "capitalize",
                      },
                    ]}
                  >
                    {m}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {error && !usage ? (
          <SectionError message={error} onRetry={loadUsage} />
        ) : null}

        <Card style={styles.chartCard}>
          {loading && !usage ? (
            <SkeletonBox height={140} />
          ) : (
            <MiniChart
              data={chartPoints}
              primaryLabel={metric === "requests" ? "Requests" : "Tokens"}
              secondaryLabel={metric === "requests" ? "Errors" : undefined}
              height={140}
            />
          )}
        </Card>

        {loading && !usage ? (
          <>
            <SectionLabel>By Provider</SectionLabel>
            <SkeletonListCard rows={2} />
            <SectionLabel>By Application</SectionLabel>
            <SkeletonListCard rows={2} />
          </>
        ) : (
          <>
            <BreakdownCard title="By Provider" items={usage?.by_provider || []} />
            <BreakdownCard title="By Application" items={usage?.by_application || []} />
            <BreakdownCard title="By Model" items={usage?.by_model || []} />
            <BreakdownCard title="By Key" items={usage?.by_key || []} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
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
  chartCard: {
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  breakdownRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
    gap: spacing.sm,
  },
});
