import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { apiRequest } from "../../../api/client";
import { ProviderItem, ProviderKeyItem } from "../../../api/types";
import { Button } from "../../../components/ui/Button";
import { Card, SectionLabel } from "../../../components/ui/Card";
import { EmptyState } from "../../../components/ui/EmptyState";
import { Input } from "../../../components/ui/Input";
import { ScreenHeader } from "../../../components/ui/ScreenHeader";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import { useToast } from "../../../context/ToastContext";
import { useTheme } from "../../../theme/ThemeContext";
import { radius, spacing, type } from "../../../theme/tokens";

export default function ProviderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const { pushToast } = useToast();

  const [provider, setProvider] = useState<ProviderItem | null>(null);
  const [keys, setKeys] = useState<ProviderKeyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [kLabel, setKLabel] = useState("");
  const [kSecret, setKSecret] = useState("");
  const [kPriority, setKPriority] = useState("100");
  const [kQuota, setKQuota] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const [busyKeyId, setBusyKeyId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [pList, kList] = await Promise.all([
        apiRequest<ProviderItem[]>("/api/admin/providers"),
        apiRequest<ProviderKeyItem[]>(`/api/admin/keys?provider_id=${id}`),
      ]);
      setProvider(pList.find((p) => p.id === id) || null);
      setKeys(kList);
    } catch (err: any) {
      pushToast(err.message || "Failed to load provider", "error");
    } finally {
      setLoading(false);
    }
  }, [id, pushToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  async function handleAddKey() {
    if (!kLabel.trim() || !kSecret.trim()) {
      pushToast("Label and API key are required", "error");
      return;
    }
    setSavingKey(true);
    try {
      await apiRequest(`/api/admin/providers/${id}/keys`, {
        method: "POST",
        body: JSON.stringify({
          label: kLabel.trim(),
          api_key: kSecret.trim(),
          priority: kPriority ? Number(kPriority) : 100,
          manual_quota_limit: kQuota ? Number(kQuota) : null,
        }),
      });
      setKLabel("");
      setKSecret("");
      setKPriority("100");
      setKQuota("");
      setAddOpen(false);
      pushToast("Upstream key encrypted & saved", "success");
      loadData();
    } catch (err: any) {
      pushToast(err.message || "Failed to add key", "error");
    } finally {
      setSavingKey(false);
    }
  }

  async function testKey(keyId: string) {
    setBusyKeyId(keyId);
    try {
      const res = await apiRequest<{ valid: boolean; message: string }>(
        `/api/admin/keys/${keyId}/test`,
        { method: "POST" }
      );
      pushToast(res.message, res.valid ? "success" : "error");
      loadData();
    } catch (err: any) {
      pushToast(err.message || "Key test failed", "error");
    } finally {
      setBusyKeyId(null);
    }
  }

  async function resetKey(keyId: string) {
    setBusyKeyId(keyId);
    try {
      await apiRequest(`/api/admin/keys/${keyId}/reset`, { method: "POST" });
      pushToast("Key reset to active", "success");
      loadData();
    } catch (err: any) {
      pushToast(err.message || "Failed to reset key", "error");
    } finally {
      setBusyKeyId(null);
    }
  }

  function confirmDeleteKey(key: ProviderKeyItem) {
    Alert.alert("Delete Upstream Key", `Delete "${key.label}"?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await apiRequest(`/api/admin/keys/${key.id}`, { method: "DELETE" });
            pushToast("Key deleted", "info");
            loadData();
          } catch (err: any) {
            pushToast(err.message || "Failed to delete key", "error");
          }
        },
      },
    ]);
  }

  function confirmDeleteProvider() {
    if (!provider) return;
    Alert.alert(
      "Delete Provider",
      `Delete "${provider.name}" and all its upstream keys and models?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              await apiRequest(`/api/admin/providers/${provider.id}`, {
                method: "DELETE",
              });
              pushToast("Provider deleted", "info");
              router.back();
            } catch (err: any) {
              pushToast(err.message || "Failed to delete provider", "error");
            }
          },
        },
      ]
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.grouped }]} edges={["top"]}>
      <ScreenHeader
        title={provider?.name || "Provider"}
        subtitle={provider ? `${provider.adapter_type} · ${provider.key_selection_strategy}` : undefined}
        onBack={() => router.back()}
        right={
          <View style={styles.headerActions}>
            <Button title="Add Key" size="sm" onPress={() => setAddOpen(true)} />
            {provider ? (
              <Pressable
                onPress={confirmDeleteProvider}
                style={({ pressed }) => [styles.trashBtn, { opacity: pressed ? 0.6 : 1 }]}
                accessibilityLabel="Delete provider"
              >
                <Ionicons name="trash-outline" size={20} color={colors.danger} />
              </Pressable>
            ) : null}
          </View>
        }
      />

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="small" color={colors.textSecondary} />
        </View>
      ) : !provider ? (
        <EmptyState title="Provider not found" actionLabel="Go Back" onAction={() => router.back()} />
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
          <Card style={styles.summaryCard}>
            <View style={styles.summaryTop}>
              <Text style={[type.rowTitle, { color: colors.text }]}>Status</Text>
              <StatusBadge status={provider.health_status} />
            </View>
            <Text style={[type.caption, { color: colors.textSecondary, marginTop: 6 }]}>
              Base URL: {provider.base_url}
            </Text>
          </Card>

          <SectionLabel>Upstream Keys</SectionLabel>
          {keys.length === 0 ? (
            <EmptyState
              title="No keys registered"
              description="Add an upstream API key for this provider."
              actionLabel="Add Key"
              onAction={() => setAddOpen(true)}
            />
          ) : (
            <View style={styles.keyList}>
              {keys.map((k) => {
                const busy = busyKeyId === k.id;
                return (
                  <Card key={k.id} style={styles.keyCard}>
                    <View style={styles.keyTop}>
                      <View style={{ flex: 1 }}>
                        <Text style={[type.rowTitle, { color: colors.text }]}>
                          {k.label}
                        </Text>
                        <Text style={[type.caption, { color: colors.textSecondary }]}>
                          {k.key_hint} · {k.successful_requests}/{k.total_requests} reqs ·{" "}
                          {k.estimated_tokens.toLocaleString()} tok
                        </Text>
                      </View>
                      <StatusBadge status={k.status} />
                    </View>

                    <View style={styles.keyActions}>
                      <Button
                        title="Test"
                        variant="secondary"
                        size="sm"
                        loading={busy}
                        onPress={() => testKey(k.id)}
                      />
                      <Button
                        title="Reset"
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        onPress={() => resetKey(k.id)}
                      />
                      <Button
                        title="Delete"
                        variant="ghost"
                        size="sm"
                        onPress={() => confirmDeleteKey(k)}
                      />
                    </View>
                  </Card>
                );
              })}
            </View>
          )}
        </ScrollView>
      )}

      <Modal
        visible={addOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAddOpen(false)}
      >
        <Pressable style={styles.backdrop} onPress={() => setAddOpen(false)}>
          <Pressable
            style={[
              styles.sheet,
              { backgroundColor: colors.card, borderColor: colors.separator },
            ]}
            onPress={() => {}}
          >
            <Text style={[type.headline, { color: colors.text, marginBottom: spacing.md }]}>
              Add Upstream Key
            </Text>
            <View style={styles.form}>
              <Input
                label="Label"
                value={kLabel}
                onChangeText={setKLabel}
                placeholder="e.g. Gemini Key 1"
              />
              <Input
                label="API Key"
                value={kSecret}
                onChangeText={setKSecret}
                placeholder="AIza..."
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
              />
              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Priority"
                    value={kPriority}
                    onChangeText={setKPriority}
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Token Cap (optional)"
                    value={kQuota}
                    onChangeText={setKQuota}
                    placeholder="Unlimited"
                    keyboardType="numeric"
                  />
                </View>
              </View>
              <View style={styles.sheetActions}>
                <Button
                  title="Cancel"
                  variant="secondary"
                  size="sm"
                  onPress={() => setAddOpen(false)}
                />
                <Button
                  title="Save Key"
                  size="sm"
                  loading={savingKey}
                  onPress={handleAddKey}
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
  headerActions: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  trashBtn: { padding: 4 },
  scroll: { padding: spacing.md, paddingBottom: spacing.xl * 2 },
  summaryCard: { padding: spacing.md },
  summaryTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  keyList: { gap: spacing.sm + 4 },
  keyCard: { padding: spacing.md, gap: spacing.sm + 4 },
  keyTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: spacing.sm },
  keyActions: { flexDirection: "row", gap: spacing.sm },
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
  twoCol: { flexDirection: "row", gap: spacing.sm },
  sheetActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
});
