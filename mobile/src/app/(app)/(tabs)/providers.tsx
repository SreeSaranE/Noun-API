import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { apiRequest } from "../../../api/client";
import { ProviderItem, ProviderKeyItem } from "../../../api/types";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { EmptyState } from "../../../components/ui/EmptyState";
import { Input } from "../../../components/ui/Input";
import { ScreenHeader } from "../../../components/ui/ScreenHeader";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import { useToast } from "../../../context/ToastContext";
import { useTheme } from "../../../theme/ThemeContext";
import { radius, spacing, type } from "../../../theme/tokens";

export default function ProvidersScreen() {
  const router = useRouter();
  const { colors } = useTheme();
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

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const [pData, kData] = await Promise.all([
        apiRequest<ProviderItem[]>("/api/admin/providers"),
        apiRequest<ProviderKeyItem[]>("/api/admin/keys"),
      ]);
      setProviders(pData);
      setKeys(kData);
    } catch (err: any) {
      const msg = err.message || "Failed to load providers";
      setError(msg);
      pushToast(msg, "error");
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData();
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
      loadData();
    } catch (err: any) {
      pushToast(err.message || "Failed to create provider", "error");
    } finally {
      setCreating(false);
    }
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.grouped }]} edges={["top"]}>
      <ScreenHeader
        title="Providers & Keys"
        subtitle={`${providers.length} provider${providers.length === 1 ? "" : "s"}`}
        right={
          <Button title="Add" size="sm" onPress={() => setModalOpen(true)} />
        }
      />

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="small" color={colors.textSecondary} />
        </View>
      ) : error && providers.length === 0 ? (
        <EmptyState
          title="Could not load providers"
          description={error}
          actionLabel="Retry"
          onAction={loadData}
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
          {providers.length === 0 ? (
            <EmptyState
              title="No providers configured"
              description="Add a provider to store encrypted upstream API keys."
              actionLabel="Add Provider"
              onAction={() => setModalOpen(true)}
            />
          ) : (
            <Card divided>
              {providers.map((p) => {
                const count = keys.filter((k) => k.provider_id === p.id).length;
                return (
                  <Pressable
                    key={p.id}
                    onPress={() => router.push(`/provider/${p.id}`)}
                    style={({ pressed }) => [styles.row, { opacity: pressed ? 0.65 : 1 }]}
                  >
                    <View style={styles.rowLeft}>
                      <Text style={[type.rowTitle, { color: colors.text }]} numberOfLines={1}>
                        {p.name}
                      </Text>
                      <Text style={[type.caption, { color: colors.textSecondary }]}>
                        {p.adapter_type} · {count} key{count === 1 ? "" : "s"} ·{" "}
                        {p.key_selection_strategy}
                      </Text>
                    </View>
                    <View style={styles.rowRight}>
                      <StatusBadge status={p.health_status} />
                      <Ionicons
                        name="chevron-forward"
                        size={18}
                        color={colors.textTertiary}
                      />
                    </View>
                  </Pressable>
                );
              })}
            </Card>
          )}
        </ScrollView>
      )}

      <Modal
        visible={modalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setModalOpen(false)}
      >
        <Pressable style={styles.backdrop} onPress={() => setModalOpen(false)}>
          <Pressable
            style={[
              styles.sheet,
              { backgroundColor: colors.card, borderColor: colors.separator },
            ]}
            onPress={() => {}}
          >
            <Text style={[type.headline, { color: colors.text, marginBottom: spacing.md }]}>
              Add Provider
            </Text>

            <View style={styles.form}>
              <Input
                label="Provider Name"
                value={pName}
                onChangeText={setPName}
                placeholder="e.g. Google AI"
              />

              <View style={{ gap: spacing.xs + 2 }}>
                <Text style={[type.caption, { color: colors.textSecondary, fontWeight: "500" }]}>
                  Adapter Type
                </Text>
                <View style={styles.adapterRow}>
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
                          styles.adapterChip,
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
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  scroll: { padding: spacing.md, paddingBottom: spacing.xl * 2 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 6,
  },
  rowLeft: { flex: 1, gap: 2 },
  rowRight: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    justifyContent: "center",
    padding: spacing.md,
  },
  sheet: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.lg,
  },
  form: { gap: spacing.md },
  adapterRow: { flexDirection: "row", gap: spacing.sm },
  adapterChip: {
    flex: 1,
    alignItems: "center",
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  sheetActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
});
