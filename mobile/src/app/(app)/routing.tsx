import React, { useCallback, useEffect, useState } from "react";
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { apiRequest } from "../../api/client";
import { ProviderItem, RoutingPolicyItem } from "../../api/types";
import { Button } from "../../components/ui/Button";
import { Card, SectionLabel } from "../../components/ui/Card";
import { EmptyState } from "../../components/ui/EmptyState";
import { Input } from "../../components/ui/Input";
import { SectionError, SkeletonListCard } from "../../components/ui/Skeleton";
import { useTopBarConfig } from "../../context/TopBarContext";
import { useToast } from "../../context/ToastContext";
import { useTheme } from "../../theme/ThemeContext";
import { radius, spacing, type } from "../../theme/tokens";
import { confirmAction } from "../../utils/confirm";

export default function RoutingScreen() {
  const { colors } = useTheme();
  const { pushToast } = useToast();

  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [policies, setPolicies] = useState<RoutingPolicyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState("");
  const [pattern, setPattern] = useState("");
  const [primaryId, setPrimaryId] = useState("");
  const [maxRetries, setMaxRetries] = useState("3");
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const [p, r] = await Promise.all([
        apiRequest<ProviderItem[]>("/api/admin/providers"),
        apiRequest<RoutingPolicyItem[]>("/api/admin/routing"),
      ]);
      setProviders(p);
      setPolicies(r);
      if (p.length > 0) setPrimaryId((prev) => prev || p[0].id);
    } catch (err: any) {
      const msg = err.message || "Failed to load routing policies";
      setError(msg);
      pushToast(msg, "error");
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  async function handleCreate() {
    if (!name.trim() || !pattern.trim() || !primaryId) {
      pushToast("Fill policy name, pattern, and primary provider", "error");
      return;
    }
    setSaving(true);
    try {
      const parsedRetries = Number.parseInt(maxRetries.trim(), 10);
      await apiRequest("/api/admin/routing", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          model_pattern: pattern.trim(),
          primary_provider_id: primaryId,
          max_retries: Number.isNaN(parsedRetries) ? 3 : Math.max(0, parsedRetries),
        }),
      });
      setName("");
      setPattern("");
      setMaxRetries("3");
      setAddOpen(false);
      pushToast("Routing policy created", "success");
      loadData();
    } catch (err: any) {
      pushToast(err.message || "Failed to create policy", "error");
    } finally {
      setSaving(false);
    }
  }

  function confirmDelete(policy: RoutingPolicyItem) {
    confirmAction("Delete Routing Policy", `Delete "${policy.name}"?`, async () => {
      try {
        await apiRequest(`/api/admin/routing/${policy.id}`, { method: "DELETE" });
        pushToast("Policy deleted", "info");
        loadData();
      } catch (err: any) {
        pushToast(err.message || "Failed to delete policy", "error");
      }
    });
  }

  const provMap = Object.fromEntries(providers.map((p) => [p.id, p.name]));

  useTopBarConfig(
    () => ({
      title: "Routing Policies",
      actions: [
        {
          key: "add-policy",
          label: "Add",
          disabled: providers.length === 0,
          onPress: () => setAddOpen(true),
        },
      ],
    }),
    [providers.length]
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
        <SectionLabel>Policies</SectionLabel>
        {loading && policies.length === 0 ? (
          <SkeletonListCard rows={3} />
        ) : error && policies.length === 0 ? (
          <SectionError message={error} onRetry={loadData} />
        ) : policies.length === 0 ? (
          <EmptyState
            title="No routing policies"
            description={
              providers.length === 0
                ? "Add a provider first before creating routing policies."
                : "Create a wildcard pattern policy to customize provider routing."
            }
            actionLabel={providers.length > 0 ? "Add Policy" : undefined}
            onAction={providers.length > 0 ? () => setAddOpen(true) : undefined}
          />
        ) : (
          <Card divided>
            {policies.map((p) => (
              <View key={p.id} style={styles.row}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[type.rowTitle, { color: colors.text }]}>{p.name}</Text>
                  <Text style={[type.caption, { color: colors.textSecondary }]}>
                    {p.model_pattern} → {provMap[p.primary_provider_id] || p.primary_provider_id} ·
                    Retries: {p.max_retries}
                  </Text>
                </View>
                <Pressable onPress={() => confirmDelete(p)} hitSlop={8}>
                  <Ionicons name="trash-outline" size={18} color={colors.danger} />
                </Pressable>
              </View>
            ))}
          </Card>
        )}
      </ScrollView>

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
              Add Routing Policy
            </Text>
            <View style={styles.form}>
              <Input
                label="Policy Name"
                value={name}
                onChangeText={setName}
                placeholder="e.g. Gemini Wildcard"
              />
              <Input
                label="Model Pattern"
                value={pattern}
                onChangeText={setPattern}
                placeholder="e.g. gemini-*"
                autoCapitalize="none"
              />
              <View style={{ gap: spacing.xs + 2 }}>
                <Text style={[type.caption, { color: colors.textSecondary, fontWeight: "500" }]}>
                  Primary Provider
                </Text>
                <View style={styles.chipsWrap}>
                  {providers.map((p) => {
                    const active = primaryId === p.id;
                    return (
                      <Pressable
                        key={p.id}
                        onPress={() => setPrimaryId(p.id)}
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
                              color: active ? colors.accent : colors.textSecondary,
                              fontWeight: "600",
                            },
                          ]}
                        >
                          {p.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <Input
                label="Max Retries"
                value={maxRetries}
                onChangeText={setMaxRetries}
                keyboardType="numeric"
              />
              <View style={styles.sheetActions}>
                <Button
                  title="Cancel"
                  variant="secondary"
                  size="sm"
                  onPress={() => setAddOpen(false)}
                />
                <Button title="Save" size="sm" loading={saving} onPress={handleCreate} />
              </View>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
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
  backdrop: { flex: 1, backgroundColor: "rgba(0, 0, 0, 0.5)", justifyContent: "center", padding: spacing.md },
  sheet: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: spacing.lg },
  form: { gap: spacing.md },
  chipsWrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs + 2 },
  chip: { paddingHorizontal: spacing.sm + 4, paddingVertical: 6, borderRadius: radius.sm, borderWidth: 1 },
  sheetActions: { flexDirection: "row", justifyContent: "flex-end", gap: spacing.sm, marginTop: spacing.xs },
});
