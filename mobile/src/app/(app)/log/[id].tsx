import React, { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { apiRequest } from "../../../api/client";
import { RequestLogDetail } from "../../../api/types";
import { Card, SectionLabel } from "../../../components/ui/Card";
import { EmptyState } from "../../../components/ui/EmptyState";
import { SkeletonListCard } from "../../../components/ui/Skeleton";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import { useTopBarConfig } from "../../../context/TopBarContext";
import { useToast } from "../../../context/ToastContext";
import { useTheme } from "../../../theme/ThemeContext";
import { radius, spacing, type } from "../../../theme/tokens";

export default function LogDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const { pushToast } = useToast();

  const [detail, setDetail] = useState<RequestLogDetail | null>(null);
  const [loading, setLoading] = useState(true);

  const loadDetail = useCallback(async () => {
    try {
      const res = await apiRequest<RequestLogDetail>(`/api/admin/logs/${id}`);
      setDetail(res);
    } catch (err: any) {
      pushToast(err.message || "Failed to load log detail", "error");
    } finally {
      setLoading(false);
    }
  }, [id, pushToast]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useTopBarConfig(
    () => ({
      title: "Request Detail",
      subtitle: detail?.model_requested,
      showBack: true,
    }),
    [detail?.model_requested]
  );

  return (
    <View style={[styles.safe, { backgroundColor: colors.grouped }]}>

      {loading && !detail ? (
        <View style={styles.scroll}>
          <SkeletonListCard rows={4} />
        </View>
      ) : !detail ? (
        <EmptyState
          title="Log not found"
          actionLabel="Go Back"
          onAction={() => (router.canGoBack() ? router.back() : router.replace("/logs"))}
        />
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <Card style={styles.summaryCard}>
            <View style={styles.topRow}>
              <StatusBadge status={detail.status} />
              <Text style={[type.caption, { color: colors.textSecondary }]}>
                HTTP {detail.http_status} · {detail.latency_ms} ms
              </Text>
            </View>
            <Text style={[type.caption, { color: colors.textSecondary }]}>
              ID: {detail.id}
            </Text>
            <Text style={[type.caption, { color: colors.textSecondary }]}>
              App: {detail.application_name || "—"} · Provider: {detail.provider_name || "—"} (
              {detail.provider_key_label || "—"})
            </Text>
            <Text style={[type.caption, { color: colors.textSecondary }]}>
              Tokens: {detail.input_tokens} in / {detail.output_tokens} out ({detail.total_tokens}{" "}
              total)
              {detail.estimated_cost != null
                ? ` · $${detail.estimated_cost.toFixed(6)}`
                : ""}
            </Text>
            {detail.error_message ? (
              <Text style={[type.caption, { color: colors.danger }]}>
                Error: {detail.error_message}
              </Text>
            ) : null}
          </Card>

          <SectionLabel>Attempt History</SectionLabel>
          <Card divided>
            {detail.attempts.length === 0 ? (
              <View style={styles.attemptRow}>
                <Text style={[type.caption, { color: colors.textSecondary }]}>
                  No upstream attempts recorded.
                </Text>
              </View>
            ) : (
              detail.attempts.map((a) => (
                <View key={a.id} style={styles.attemptRow}>
                  <Text style={[type.label, { color: colors.text }]}>
                    Attempt #{a.attempt_number}: {a.provider_name || "Provider"} (
                    {a.provider_key_label || "—"})
                  </Text>
                  <Text style={[type.caption, { color: colors.textSecondary }]}>
                    HTTP {a.http_status ?? "—"} · {a.latency_ms} ms
                  </Text>
                  {a.error_detail ? (
                    <Text style={[type.caption, { color: colors.danger }]}>
                      {a.error_detail}
                    </Text>
                  ) : null}
                </View>
              ))
            )}
          </Card>

          {detail.request_payload ? (
            <>
              <SectionLabel>Request Payload</SectionLabel>
              <Card style={styles.payloadCard}>
                <Text
                  selectable
                  style={[
                    type.caption,
                    styles.mono,
                    { color: colors.text, backgroundColor: colors.surface },
                  ]}
                >
                  {JSON.stringify(detail.request_payload, null, 2)}
                </Text>
              </Card>
            </>
          ) : null}

          {detail.response_payload ? (
            <>
              <SectionLabel>Response Payload</SectionLabel>
              <Card style={styles.payloadCard}>
                <Text
                  selectable
                  style={[
                    type.caption,
                    styles.mono,
                    { color: colors.text, backgroundColor: colors.surface },
                  ]}
                >
                  {JSON.stringify(detail.response_payload, null, 2)}
                </Text>
              </Card>
            </>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  scroll: { padding: spacing.md, paddingBottom: spacing.xl * 2 },
  summaryCard: { padding: spacing.md, gap: 6 },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  attemptRow: { padding: spacing.md, gap: 3 },
  payloadCard: { padding: spacing.sm },
  mono: {
    fontFamily: "monospace",
    fontSize: 12,
    padding: spacing.sm,
    borderRadius: radius.sm,
  },
});
