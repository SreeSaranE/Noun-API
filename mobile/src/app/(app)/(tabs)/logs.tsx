import React, { useCallback, useEffect, useState } from "react";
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
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { apiRequest } from "../../../api/client";
import { RequestLogItem } from "../../../api/types";
import { EmptyState } from "../../../components/ui/EmptyState";
import { ScreenHeader } from "../../../components/ui/ScreenHeader";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import { useToast } from "../../../context/ToastContext";
import { useTheme } from "../../../theme/ThemeContext";
import { radius, spacing, type } from "../../../theme/tokens";

const PAGE_SIZE = 30;

const STATUS_OPTIONS = [
  { id: "", label: "All" },
  { id: "success", label: "Success" },
  { id: "error", label: "Error" },
  { id: "rate_limited", label: "429" },
] as const;

export default function LogsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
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

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchLogs = useCallback(
    async (offset: number, append: boolean) => {
      try {
        setError(null);
        const params = new URLSearchParams({
          limit: String(PAGE_SIZE),
          offset: String(offset),
        });
        if (search) params.set("search", search);
        if (statusFilter) params.set("status", statusFilter);

        const res = await apiRequest<{ total: number; items: RequestLogItem[] }>(
          `/api/admin/logs?${params.toString()}`
        );
        setTotal(res.total);
        setLogs((prev) => (append ? [...prev, ...res.items] : res.items));
      } catch (err: any) {
        const msg = err.message || "Failed to load logs";
        setError(msg);
        pushToast(msg, "error");
      } finally {
        setLoading(false);
        setLoadingMore(false);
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
    if (loadingMore || loading || logs.length >= total) return;
    setLoadingMore(true);
    fetchLogs(logs.length, true);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.grouped }]} edges={["top"]}>
      <ScreenHeader title="Request Logs" subtitle={`${total.toLocaleString()} total`} />

      <View style={[styles.filterBox, { borderBottomColor: colors.separator }]}>
        <View style={[styles.searchBar, { backgroundColor: colors.surface }]}>
          <Ionicons name="search" size={16} color={colors.textTertiary} />
          <TextInput
            style={[type.body, styles.searchInput, { color: colors.text }]}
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
              <Ionicons name="close-circle" size={16} color={colors.textTertiary} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.chipsRow}>
          {STATUS_OPTIONS.map((opt) => {
            const active = statusFilter === opt.id;
            return (
              <Pressable
                key={opt.id || "all"}
                onPress={() => setStatusFilter(opt.id)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? colors.surface : "transparent",
                    borderColor: active ? colors.accent : colors.separator,
                  },
                ]}
              >
                <Text
                  style={[
                    type.caption,
                    {
                      fontSize: 12,
                      color: active ? colors.accent : colors.textSecondary,
                      fontWeight: "600",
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

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="small" color={colors.textSecondary} />
        </View>
      ) : error && logs.length === 0 ? (
        <EmptyState
          title="Could not load logs"
          description={error}
          actionLabel="Retry"
          onAction={() => fetchLogs(0, false)}
        />
      ) : (
        <FlatList
          data={logs}
          keyExtractor={(item) => item.id}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.textSecondary}
            />
          }
          onEndReached={onEndReached}
          onEndReachedThreshold={0.4}
          contentContainerStyle={logs.length === 0 ? styles.emptyContainer : undefined}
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
          renderItem={({ item }) => (
            <Pressable
              onPress={() => router.push(`/log/${item.id}`)}
              style={({ pressed }) => [
                styles.row,
                {
                  backgroundColor: pressed ? colors.surface : colors.card,
                  borderBottomColor: colors.separator,
                },
              ]}
            >
              <View style={styles.rowTop}>
                <Text style={[type.label, { color: colors.text, flex: 1 }]} numberOfLines={1}>
                  {item.model_requested}
                </Text>
                <StatusBadge status={item.status} />
              </View>
              <View style={styles.rowMeta}>
                <Text style={[type.caption, { color: colors.textSecondary, flex: 1 }]} numberOfLines={1}>
                  {item.application_name || "App"} · {item.provider_name || "Provider"}
                </Text>
                <Text style={[type.caption, { color: colors.textTertiary }]}>
                  {item.latency_ms} ms · {item.total_tokens} tok
                </Text>
              </View>
              <Text style={[type.caption, { color: colors.textTertiary, fontSize: 11 }]}>
                {new Date(item.created_at).toLocaleString()}
                {item.failover_occurred ? ` · Failover (${item.retry_count})` : ""}
              </Text>
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  filterBox: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    height: 40,
    paddingHorizontal: spacing.sm + 4,
    borderRadius: radius.sm,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 0,
  },
  chipsRow: {
    flexDirection: "row",
    gap: spacing.xs + 2,
  },
  chip: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 5,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  emptyContainer: { flexGrow: 1, justifyContent: "center" },
  footerLoader: { paddingVertical: spacing.md, alignItems: "center" },
  row: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  rowTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  rowMeta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
});
