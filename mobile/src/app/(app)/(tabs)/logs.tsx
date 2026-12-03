import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { ApiError, apiRequest } from "../../../api/client";
import { RequestLogItem } from "../../../api/types";
import { getErrorMessage } from "../../../utils/validation";
import { EmptyState } from "../../../components/ui/EmptyState";
import { SectionError, SkeletonListCard } from "../../../components/ui/Skeleton";
import { useTopBarConfig } from "../../../context/TopBarContext";
import { useToast } from "../../../context/ToastContext";
import { useTheme } from "../../../theme/ThemeContext";
import { fonts, radius, spacing, type } from "../../../theme/tokens";
import { formatCompact } from "../../../utils/format";

const PAGE_SIZE = 30;

const STATUS_OPTIONS = [
  { id: "", label: "All" },
  { id: "success", label: "Success" },
  { id: "error", label: "Error" },
  { id: "rate_limited", label: "429" },
] as const;

export default function LogsScreen() {
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const { pushToast } = useToast();

  const [logs, setLogs] = useState<RequestLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const fetchLogs = useCallback(
    async (offset: number, append: boolean) => {
      if (!append) {
        abortRef.current?.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;
      const reqId = ++requestIdRef.current;

      try {
        setError(null);
        const params = new URLSearchParams({
          limit: String(PAGE_SIZE),
          offset: String(offset),
        });
        if (search) params.set("search", search);
        if (statusFilter) params.set("status", statusFilter);

        const res = await apiRequest<{ total: number; items: RequestLogItem[] }>(
          `/api/admin/logs?${params.toString()}`,
          { signal: controller.signal }
        );
        if (reqId !== requestIdRef.current) return;
        setTotal(res.total);
        setLogs((prev) => (append ? [...prev, ...res.items] : res.items));
      } catch (err: unknown) {
        if (reqId !== requestIdRef.current) return;
        if (err instanceof ApiError && err.isAborted) return;
        const msg = getErrorMessage(err, "Failed to load logs");
        setError(msg);
        pushToast(msg, "error");
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [pushToast, search, statusFilter]
  );

  useEffect(() => {
    setLoading(true);
    fetchLogs(0, false);
  }, [fetchLogs]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchLogs(0, false);
    setRefreshing(false);
  };

  const onEndReached = () => {
    if (loadingMore || loading || refreshing || logs.length >= total) return;
    setLoadingMore(true);
    fetchLogs(logs.length, true);
  };

  useTopBarConfig(
    () => ({
      title: "Logs",
      minimal: true,
    }),
    []
  );

  const pillBg = colors.pill;
  const tileBg = colors.surface;

  return (
    <View style={[styles.safe, { backgroundColor: colors.background }]}>
      {/* Hero + Search + Status Filter */}
      <View style={styles.headerBlock}>
        <View style={styles.heroRow}>
          <Text style={[styles.heroTitle, { color: colors.text }]}>Logs</Text>
          <View style={[styles.countPill, { backgroundColor: pillBg }]}>
            <Text style={[styles.countPillText, { color: colors.textSecondary }]}>
              {total.toLocaleString()} total
            </Text>
          </View>
        </View>

        <View style={[styles.searchBar, { backgroundColor: tileBg }]}>
          <Ionicons name="search-outline" size={16} color={colors.textTertiary} />
          <TextInput
            style={[styles.searchInput, { color: colors.text }]}
            placeholder="Search model or ID..."
            placeholderTextColor={colors.textTertiary}
            value={searchInput}
            onChangeText={setSearchInput}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
          />
          {searchInput.length > 0 ? (
            <Pressable onPress={() => setSearchInput("")} hitSlop={10}>
              <Ionicons
                name="close-circle"
                size={16}
                color={colors.textTertiary}
              />
            </Pressable>
          ) : null}
        </View>

        <View style={[styles.segmented, { backgroundColor: tileBg }]}>
          {STATUS_OPTIONS.map((opt) => {
            const active = statusFilter === opt.id;
            return (
              <Pressable
                key={opt.id || "all"}
                onPress={() => setStatusFilter(opt.id)}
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

      {loading && logs.length === 0 ? (
        <View style={styles.listPad}>
          <SkeletonListCard rows={5} />
        </View>
      ) : error && logs.length === 0 ? (
        <View style={styles.listPad}>
          <SectionError message={error} onRetry={() => fetchLogs(0, false)} />
        </View>
      ) : (
        <FlatList
          data={logs}
          keyExtractor={(item) => item.id}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.textSecondary}
            />
          }
          onEndReached={onEndReached}
          onEndReachedThreshold={0.4}
          contentContainerStyle={
            logs.length === 0 ? styles.emptyContainer : styles.listContent
          }
          ListEmptyComponent={
            <EmptyState
              title="No matching logs"
              description="Adjust your search or status filter."
            />
          }
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color={colors.textSecondary} />
              </View>
            ) : undefined
          }
          renderItem={({ item }) => {
            const dotColor =
              item.status === "success"
                ? colors.success
                : item.status === "rate_limited"
                  ? colors.warning
                  : colors.danger;

            return (
              <Pressable
                onPress={() => router.push(`/log/${item.id}`)}
                style={({ pressed }) => [
                  styles.logCard,
                  {
                    backgroundColor: tileBg,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                <View style={styles.rowTop}>
                  <View style={styles.titleWrap}>
                    <View
                      style={[styles.statusDot, { backgroundColor: dotColor }]}
                    />
                    <Text
                      style={[styles.modelTitle, { color: colors.text }]}
                      numberOfLines={1}
                    >
                      {item.model_requested}
                    </Text>
                  </View>

                  <View style={styles.topRight}>
                    <View
                      style={[styles.latencyPill, { backgroundColor: colors.card }]}
                    >
                      <Text
                        style={[
                          styles.latencyText,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {item.latency_ms}ms
                      </Text>
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={15}
                      color={colors.textTertiary}
                    />
                  </View>
                </View>

                <View style={styles.rowMeta}>
                  <Text
                    style={[type.caption, { color: colors.textSecondary, flex: 1 }]}
                    numberOfLines={1}
                  >
                    {item.application_name || "App"} ·{" "}
                    {item.provider_name || "Provider"}
                  </Text>
                  <Text style={[styles.tokText, { color: colors.textSecondary }]}>
                    {formatCompact(item.total_tokens)} tok
                  </Text>
                </View>

                <View style={styles.rowFoot}>
                  <Text style={[styles.timeText, { color: colors.textTertiary }]}>
                    {new Date(item.created_at).toLocaleString()}
                  </Text>
                  <View style={styles.footBadges}>
                    {item.http_status >= 400 ? (
                      <Text style={[styles.errCode, { color: dotColor }]}>
                        HTTP {item.http_status}
                      </Text>
                    ) : null}
                    {item.failover_occurred ? (
                      <Text
                        style={[styles.failoverText, { color: colors.warning }]}
                      >
                        Failover ({item.retry_count})
                      </Text>
                    ) : null}
                  </View>
                </View>
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  headerBlock: {
    paddingHorizontal: spacing.md + 4,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    gap: spacing.sm + 2,
  },
  heroRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  heroTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.8,
  },
  countPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  countPillText: {
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    height: 42,
    paddingHorizontal: 12,
    borderRadius: radius.md,
  },
  searchInput: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 14,
    paddingVertical: 0,
  },
  segmented: {
    flexDirection: "row",
    borderRadius: radius.md,
    padding: 3,
  },
  segBtn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 6,
    borderRadius: radius.sm + 1,
  },
  segText: {
    fontSize: 13,
  },
  listPad: {
    paddingHorizontal: spacing.md + 4,
  },
  listContent: {
    paddingHorizontal: spacing.md + 4,
    paddingBottom: spacing.xl * 2,
    gap: spacing.sm + 2,
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: spacing.md + 4,
  },
  footerLoader: {
    paddingVertical: spacing.md,
    alignItems: "center",
  },
  logCard: {
    borderRadius: radius.card,
    padding: spacing.md - 2,
    gap: 5,
  },
  rowTop: {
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
  modelTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 15,
    letterSpacing: -0.2,
    flex: 1,
  },
  topRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  latencyPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm - 2,
  },
  latencyText: {
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  rowMeta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    marginLeft: 16,
  },
  tokText: {
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  rowFoot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    marginLeft: 16,
    marginTop: 1,
  },
  timeText: {
    fontFamily: fonts.regular,
    fontSize: 11,
  },
  footBadges: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  errCode: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
  },
  failoverText: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
  },
});
