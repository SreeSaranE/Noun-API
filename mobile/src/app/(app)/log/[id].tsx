import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { apiRequest } from "../../../api/client";
import { RequestLogDetail } from "../../../api/types";
import { EmptyState } from "../../../components/ui/EmptyState";
import { SkeletonListCard } from "../../../components/ui/Skeleton";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import { useTopBarConfig } from "../../../context/TopBarContext";
import { useToast } from "../../../context/ToastContext";
import { useTheme } from "../../../theme/ThemeContext";
import { fonts, radius, spacing, type } from "../../../theme/tokens";
import { formatCompact, formatPayloadForDisplay } from "../../../utils/format";

const PAYLOAD_PREVIEW_LIMIT = 10_000;

export default function LogDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const { pushToast } = useToast();

  const [detail, setDetail] = useState<RequestLogDetail | null>(null);
  const [payloadTab, setPayloadTab] = useState<"request" | "response">("request");
  const [payloadExpanded, setPayloadExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    setPayloadExpanded(false);
  }, [payloadTab, id]);

  const goBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/logs");
    }
  }, [router]);

  const loadDetail = useCallback(async () => {
    if (!id) return;
    try {
      const res = await apiRequest<RequestLogDetail>(
        `/api/admin/logs/${encodeURIComponent(id)}`
      );
      setDetail(res);
      if (!res.request_payload && res.response_payload) {
        setPayloadTab("response");
      }
    } catch (err: any) {
      pushToast(err.message || "Failed to load log detail", "error");
    } finally {
      setLoading(false);
    }
  }, [id, pushToast]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadDetail();
    setRefreshing(false);
  };

  async function copyPayload(obj: Record<string, unknown>) {
    try {
      await Clipboard.setStringAsync(JSON.stringify(obj, null, 2));
      pushToast("Payload copied", "success");
    } catch {
      pushToast("Failed to copy", "error");
    }
  }

  useTopBarConfig(
    () => ({
      title: "Request Detail",
      minimal: true,
      showBack: true,
      onBack: goBack,
    }),
    [goBack]
  );

  const tileBg = colors.surface;
  const hasPayload = Boolean(detail?.request_payload || detail?.response_payload);
  const activePayload =
    payloadTab === "request" ? detail?.request_payload : detail?.response_payload;
  const formattedPayload = useMemo(
    () => (activePayload ? formatPayloadForDisplay(activePayload) : ""),
    [activePayload]
  );
  const isTruncated = formattedPayload.length > PAYLOAD_PREVIEW_LIMIT && !payloadExpanded;
  const displayedPayload = isTruncated
    ? `${formattedPayload.slice(0, PAYLOAD_PREVIEW_LIMIT)}\n...`
    : formattedPayload;

  return (
    <View style={[styles.safe, { backgroundColor: colors.background }]}>
      {loading && !detail ? (
        <View style={styles.scroll}>
          <SkeletonListCard rows={4} />
        </View>
      ) : !detail ? (
        <EmptyState
          title="Log not found"
          actionLabel="Go Back"
          onAction={goBack}
        />
      ) : (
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
          {/* Hero Header */}
          <View style={styles.heroHeader}>
            <View style={styles.heroTopRow}>
              <Text
                style={[styles.heroTitle, { color: colors.text }]}
                numberOfLines={2}
              >
                {detail.model_requested}
              </Text>
              <View>
                <StatusBadge status={detail.status} />
              </View>
            </View>
            <Text style={[styles.heroSub, { color: colors.textSecondary }]}>
              {new Date(detail.created_at).toLocaleString()}
              {detail.model_resolved &&
              detail.model_resolved !== detail.model_requested
                ? ` · ${detail.model_resolved}`
                : ""}
            </Text>
          </View>

          {/* 2-Column Bento Tiles */}
          <View style={styles.bentoRow}>
            <View style={[styles.bentoTile, { backgroundColor: tileBg }]}>
              <Text style={[styles.tileTitle, { color: colors.text }]}>
                Latency.
              </Text>
              <View style={styles.bentoBottom}>
                <Text
                  style={[styles.bentoValue, { color: colors.text }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {detail.latency_ms}ms.
                </Text>
                <Text style={[type.caption, { color: colors.textSecondary }]}>
                  HTTP {detail.http_status}
                  {detail.is_streaming ? " · Stream" : ""}
                </Text>
              </View>
            </View>

            <View style={[styles.bentoTile, { backgroundColor: tileBg }]}>
              <Text style={[styles.tileTitle, { color: colors.text }]}>
                Tokens.
              </Text>
              <View style={styles.bentoBottom}>
                <Text
                  style={[styles.bentoValue, { color: colors.text }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {formatCompact(detail.total_tokens)}
                </Text>
                <Text style={[type.caption, { color: colors.textSecondary }]}>
                  {formatCompact(detail.input_tokens)} in /{" "}
                  {formatCompact(detail.output_tokens)} out
                </Text>
              </View>
            </View>
          </View>

          {/* Error Callout */}
          {detail.error_message ? (
            <View
              style={[
                styles.errorBox,
                { backgroundColor: colors.card, borderColor: colors.danger },
              ]}
            >
              <Text style={[styles.errorTitle, { color: colors.danger }]}>
                {detail.error_type || "Request Error"}
              </Text>
              <Text
                selectable
                style={[type.caption, { color: colors.text }]}
              >
                {detail.error_message}
              </Text>
            </View>
          ) : null}

          {/* Clean Bordered Metadata Card */}
          <View
            style={[
              styles.metaCard,
              { backgroundColor: colors.card, borderColor: colors.separator },
            ]}
          >
            <Text style={[styles.cardTitle, { color: colors.text }]}>
              Details
            </Text>
            <View style={styles.kvRow}>
              <Text style={[styles.kvKey, { color: colors.textSecondary }]}>
                Application
              </Text>
              <Text style={[styles.kvVal, { color: colors.text }]}>
                {detail.application_name || "—"}
              </Text>
            </View>
            <View style={styles.kvRow}>
              <Text style={[styles.kvKey, { color: colors.textSecondary }]}>
                Provider
              </Text>
              <Text style={[styles.kvVal, { color: colors.text }]}>
                {detail.provider_name || "—"}
              </Text>
            </View>
            <View style={styles.kvRow}>
              <Text style={[styles.kvKey, { color: colors.textSecondary }]}>
                Upstream key
              </Text>
              <Text style={[styles.kvVal, { color: colors.text }]}>
                {detail.provider_key_label || "—"}
              </Text>
            </View>
            {detail.estimated_cost != null && detail.estimated_cost > 0 ? (
              <View style={styles.kvRow}>
                <Text style={[styles.kvKey, { color: colors.textSecondary }]}>
                  Est. cost
                </Text>
                <Text style={[styles.kvVal, { color: colors.text }]}>
                  ${detail.estimated_cost.toFixed(6)}
                </Text>
              </View>
            ) : null}
            <View style={styles.kvRow}>
              <Text style={[styles.kvKey, { color: colors.textSecondary }]}>
                Request ID
              </Text>
              <Text
                selectable
                style={[styles.kvMono, { color: colors.textSecondary }]}
                numberOfLines={1}
              >
                {detail.id}
              </Text>
            </View>
          </View>

          {/* Attempt History */}
          <Text style={[styles.blockLabel, { color: colors.textTertiary }]}>
            Attempt history ({detail.attempts.length})
          </Text>
          <View style={[styles.listCard, { backgroundColor: tileBg }]}>
            {detail.attempts.length === 0 ? (
              <View style={styles.emptyRow}>
                <Text style={[type.caption, { color: colors.textSecondary }]}>
                  No upstream attempts recorded.
                </Text>
              </View>
            ) : (
              detail.attempts.map((a, idx) => (
                <View
                  key={a.id}
                  style={[
                    styles.attemptRow,
                    idx > 0 && {
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: colors.separator,
                    },
                  ]}
                >
                  <View style={styles.attemptTop}>
                    <Text
                      style={[styles.attemptTitle, { color: colors.text }]}
                      numberOfLines={1}
                    >
                      #{a.attempt_number} · {a.provider_name || "Provider"}
                    </Text>
                    <Text style={[type.caption, { color: colors.textSecondary }]}>
                      HTTP {a.http_status ?? "—"} · {a.latency_ms}ms
                    </Text>
                  </View>
                  {a.provider_key_label ? (
                    <Text style={[type.caption, { color: colors.textSecondary }]}>
                      Key: {a.provider_key_label}
                    </Text>
                  ) : null}
                  {a.error_detail ? (
                    <Text style={[type.caption, { color: colors.danger }]}>
                      {a.error_detail}
                    </Text>
                  ) : null}
                </View>
              ))
            )}
          </View>

          {/* Payloads (only if logged) */}
          {hasPayload ? (
            <View style={[styles.payloadCard, { backgroundColor: tileBg }]}>
              <View style={styles.payloadHeader}>
                <View style={[styles.segmented, { backgroundColor: colors.card }]}>
                  {detail.request_payload ? (
                    <Pressable
                      onPress={() => setPayloadTab("request")}
                      style={[
                        styles.segBtn,
                        payloadTab === "request" && { backgroundColor: tileBg },
                      ]}
                    >
                      <Text
                        style={[
                          styles.segText,
                          {
                            color:
                              payloadTab === "request"
                                ? colors.text
                                : colors.textSecondary,
                            fontFamily:
                              payloadTab === "request"
                                ? fonts.semiBold
                                : fonts.medium,
                          },
                        ]}
                      >
                        Request
                      </Text>
                    </Pressable>
                  ) : null}
                  {detail.response_payload ? (
                    <Pressable
                      onPress={() => setPayloadTab("response")}
                      style={[
                        styles.segBtn,
                        payloadTab === "response" && { backgroundColor: tileBg },
                      ]}
                    >
                      <Text
                        style={[
                          styles.segText,
                          {
                            color:
                              payloadTab === "response"
                                ? colors.text
                                : colors.textSecondary,
                            fontFamily:
                              payloadTab === "response"
                                ? fonts.semiBold
                                : fonts.medium,
                          },
                        ]}
                      >
                        Response
                      </Text>
                    </Pressable>
                  ) : null}
                </View>

                {activePayload ? (
                  <Pressable
                    onPress={() => copyPayload(activePayload)}
                    style={({ pressed }) => [
                      styles.copyPill,
                      { backgroundColor: colors.card, opacity: pressed ? 0.65 : 1 },
                    ]}
                  >
                    <Text style={[styles.copyText, { color: colors.text }]}>
                      Copy
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              {activePayload ? (
                <>
                  <Text
                    selectable
                    style={[
                      styles.mono,
                      { color: colors.text, backgroundColor: colors.card },
                    ]}
                  >
                    {displayedPayload}
                  </Text>
                  {isTruncated ? (
                    <Pressable
                      onPress={() => setPayloadExpanded(true)}
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        styles.copyPill,
                        {
                          alignSelf: "flex-start",
                          marginTop: spacing.xs,
                          backgroundColor: colors.card,
                          opacity: pressed ? 0.65 : 1,
                        },
                      ]}
                    >
                      <Text style={[styles.copyText, { color: colors.accent }]}>
                        Expand full payload ({Math.ceil(formattedPayload.length / 1024)} KB)
                      </Text>
                    </Pressable>
                  ) : null}
                </>
              ) : null}
            </View>
          ) : null}
        </ScrollView>
      )}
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
    gap: 4,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  heroTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.6,
    flex: 1,
  },
  heroSub: {
    fontFamily: fonts.regular,
    fontSize: 13,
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
    minHeight: 118,
    justifyContent: "space-between",
  },
  tileTitle: {
    fontFamily: fonts.medium,
    fontSize: 14,
  },
  bentoBottom: {
    marginTop: spacing.sm,
    gap: 2,
  },
  bentoValue: {
    fontFamily: fonts.regular,
    fontSize: 26,
    letterSpacing: -0.8,
  },
  errorBox: {
    borderRadius: radius.card,
    borderWidth: 1,
    padding: spacing.md,
    gap: 4,
    marginBottom: spacing.md,
  },
  errorTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  metaCard: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md + 2,
    marginBottom: spacing.lg,
  },
  cardTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 16,
    letterSpacing: -0.2,
    marginBottom: spacing.sm,
  },
  kvRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingVertical: 5,
  },
  kvKey: {
    fontFamily: fonts.regular,
    fontSize: 13,
  },
  kvVal: {
    fontFamily: fonts.medium,
    fontSize: 13,
    flexShrink: 1,
    textAlign: "right",
  },
  kvMono: {
    fontFamily: "monospace",
    fontSize: 11,
    flex: 1,
    textAlign: "right",
  },
  blockLabel: {
    fontFamily: fonts.medium,
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginBottom: spacing.sm,
    marginLeft: 2,
  },
  listCard: {
    borderRadius: 18,
    overflow: "hidden",
    marginBottom: spacing.md,
  },
  attemptRow: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 5,
    gap: 3,
  },
  attemptTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  attemptTitle: {
    fontFamily: fonts.medium,
    fontSize: 14,
    flex: 1,
  },
  emptyRow: {
    padding: spacing.md,
    alignItems: "center",
  },
  payloadCard: {
    borderRadius: 18,
    padding: spacing.md,
    gap: spacing.sm,
  },
  payloadHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  segmented: {
    flexDirection: "row",
    borderRadius: radius.md,
    padding: 3,
  },
  segBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  segText: {
    fontSize: 12,
  },
  copyPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  copyText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  mono: {
    fontFamily: "monospace",
    fontSize: 12,
    padding: spacing.sm + 2,
    borderRadius: radius.md,
  },
});
