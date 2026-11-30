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
import { apiRequest } from "../../api/client";
import { ModelItem, ProviderItem } from "../../api/types";
import { Button } from "../../components/ui/Button";
import { Card, SectionLabel } from "../../components/ui/Card";
import { EmptyState } from "../../components/ui/EmptyState";
import { Input } from "../../components/ui/Input";
import { SectionError, SkeletonListCard } from "../../components/ui/Skeleton";
import { StatusBadge } from "../../components/ui/StatusBadge";
import { useTopBarConfig } from "../../context/TopBarContext";
import { useToast } from "../../context/ToastContext";
import { useTheme } from "../../theme/ThemeContext";
import { radius, spacing, type } from "../../theme/tokens";
import { confirmAction } from "../../utils/confirm";

export default function ModelsScreen() {
  const { colors } = useTheme();
  const { pushToast } = useToast();

  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [models, setModels] = useState<ModelItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [providerId, setProviderId] = useState("");
  const [upstreamName, setUpstreamName] = useState("");
  const [alias, setAlias] = useState("");
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const [p, m] = await Promise.all([
        apiRequest<ProviderItem[]>("/api/admin/providers"),
        apiRequest<ModelItem[]>("/api/admin/models"),
      ]);
      setProviders(p);
      setModels(m);
      if (p.length > 0) setProviderId((prev) => prev || p[0].id);
    } catch (err: any) {
      const msg = err.message || "Failed to load models";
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
    if (!providerId || !upstreamName.trim()) {
      pushToast("Select a provider and enter upstream model", "error");
      return;
    }
    setSaving(true);
    try {
      await apiRequest("/api/admin/models", {
        method: "POST",
        body: JSON.stringify({
          provider_id: providerId,
          upstream_name: upstreamName.trim(),
          alias: alias.trim() || null,
        }),
      });
      setUpstreamName("");
      setAlias("");
      setAddOpen(false);
      pushToast("Model added", "success");
      loadData();
    } catch (err: any) {
      pushToast(err.message || "Failed to register model", "error");
    } finally {
      setSaving(false);
    }
  }

  async function toggleModel(m: ModelItem) {
    try {
      await apiRequest(`/api/admin/models/${m.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_enabled: !m.is_enabled }),
      });
      loadData();
    } catch (err: any) {
      pushToast(err.message || "Failed to update model", "error");
    }
  }

  function confirmDelete(m: ModelItem) {
    confirmAction("Delete Model", `Delete "${m.alias || m.upstream_name}"?`, async () => {
      try {
        await apiRequest(`/api/admin/models/${m.id}`, { method: "DELETE" });
        pushToast("Model deleted", "info");
        loadData();
      } catch (err: any) {
        pushToast(err.message || "Failed to delete model", "error");
      }
    });
  }

  const provMap = Object.fromEntries(providers.map((p) => [p.id, p.name]));

  useTopBarConfig(
    () => ({
      title: "Models",
      actions: [
        {
          key: "add-model",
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
        <SectionLabel>Registered Models</SectionLabel>
        {loading && models.length === 0 ? (
          <SkeletonListCard rows={3} />
        ) : error && models.length === 0 ? (
          <SectionError message={error} onRetry={loadData} />
        ) : models.length === 0 ? (
          <EmptyState
            title="No models registered"
            description={
              providers.length === 0
                ? "Add a provider first before registering models."
                : "Register an upstream model and optional alias."
            }
            actionLabel={providers.length > 0 ? "Register Model" : undefined}
            onAction={providers.length > 0 ? () => setAddOpen(true) : undefined}
          />
        ) : (
          <View style={styles.list}>
            {models.map((m) => (
              <Card key={m.id} style={styles.card}>
                <View style={styles.topRow}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[type.rowTitle, { color: colors.text }]}>
                      {m.alias || m.upstream_name}
                    </Text>
                    <Text style={[type.caption, { color: colors.textSecondary }]}>
                      {provMap[m.provider_id] || "Provider"} · {m.upstream_name}
                    </Text>
                  </View>
                  <StatusBadge status={m.is_enabled ? "enabled" : "disabled"} />
                </View>
                <View style={styles.actions}>
                  <Button
                    title={m.is_enabled ? "Disable" : "Enable"}
                    variant="secondary"
                    size="sm"
                    onPress={() => toggleModel(m)}
                  />
                  <Button
                    title="Delete"
                    variant="ghost"
                    size="sm"
                    onPress={() => confirmDelete(m)}
                  />
                </View>
              </Card>
            ))}
          </View>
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
              Register Model
            </Text>
            <View style={styles.form}>
              <View style={{ gap: spacing.xs + 2 }}>
                <Text style={[type.caption, { color: colors.textSecondary, fontWeight: "500" }]}>
                  Provider
                </Text>
                <View style={styles.chipsWrap}>
                  {providers.map((p) => {
                    const active = providerId === p.id;
                    return (
                      <Pressable
                        key={p.id}
                        onPress={() => setProviderId(p.id)}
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
                label="Upstream Model"
                value={upstreamName}
                onChangeText={setUpstreamName}
                placeholder="e.g. gemini-2.5-flash"
                autoCapitalize="none"
              />
              <Input
                label="Alias (optional)"
                value={alias}
                onChangeText={setAlias}
                placeholder="e.g. fast-model"
                autoCapitalize="none"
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
  list: { gap: spacing.sm + 4 },
  card: { padding: spacing.md, gap: spacing.sm + 4 },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: spacing.sm },
  actions: { flexDirection: "row", gap: spacing.sm },
  backdrop: { flex: 1, backgroundColor: "rgba(0, 0, 0, 0.5)", justifyContent: "center", padding: spacing.md },
  sheet: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: spacing.lg },
  form: { gap: spacing.md },
  chipsWrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs + 2 },
  chip: { paddingHorizontal: spacing.sm + 4, paddingVertical: 6, borderRadius: radius.sm, borderWidth: 1 },
  sheetActions: { flexDirection: "row", justifyContent: "flex-end", gap: spacing.sm, marginTop: spacing.xs },
});
