import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import Ionicons from "@expo/vector-icons/Ionicons";
import { apiRequest } from "../../../api/client";
import { ApplicationItem } from "../../../api/types";
import { Button } from "../../../components/ui/Button";
import { Card, SectionLabel, SwitchRow } from "../../../components/ui/Card";
import { EmptyState } from "../../../components/ui/EmptyState";
import { Input } from "../../../components/ui/Input";
import { ScreenHeader } from "../../../components/ui/ScreenHeader";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import { useToast } from "../../../context/ToastContext";
import { useTheme } from "../../../theme/ThemeContext";
import { radius, spacing, type } from "../../../theme/tokens";

export default function AppDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const { pushToast } = useToast();

  const [app, setApp] = useState<ApplicationItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);

  const [rpm, setRpm] = useState("");
  const [rpd, setRpd] = useState("");
  const [tpd, setTpd] = useState("");
  const [concurrent, setConcurrent] = useState("");
  const [allowedProviders, setAllowedProviders] = useState("");
  const [allowedModels, setAllowedModels] = useState("");
  const [savingLimits, setSavingLimits] = useState(false);

  const loadApp = useCallback(async () => {
    try {
      const list = await apiRequest<ApplicationItem[]>("/api/admin/applications");
      const found = list.find((a) => a.id === id) || null;
      setApp(found);
      if (found) {
        setRpm(found.rpm_limit ? String(found.rpm_limit) : "");
        setRpd(found.rpd_limit ? String(found.rpd_limit) : "");
        setTpd(found.tpd_limit ? String(found.tpd_limit) : "");
        setConcurrent(found.max_concurrent ? String(found.max_concurrent) : "");
        setAllowedProviders((found.allowed_providers || []).join(", "));
        setAllowedModels((found.allowed_models || []).join(", "));
      }
    } catch (err: any) {
      pushToast(err.message || "Failed to load application", "error");
    } finally {
      setLoading(false);
    }
  }, [id, pushToast]);

  useEffect(() => {
    loadApp();
  }, [loadApp]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadApp();
    setRefreshing(false);
  };

  async function toggleActive(next: boolean) {
    if (!app) return;
    try {
      await apiRequest(`/api/admin/applications/${app.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: next }),
      });
      loadApp();
    } catch (err: any) {
      pushToast(err.message || "Failed to update application", "error");
    }
  }

  async function generateKey() {
    if (!app) return;
    try {
      const res = await apiRequest<{ generated_api_key: string }>(
        `/api/admin/applications/${app.id}/keys`,
        { method: "POST", body: JSON.stringify({ label: "Mobile Key" }) }
      );
      setNewKey(res.generated_api_key);
      pushToast("New application key generated", "success");
      loadApp();
    } catch (err: any) {
      pushToast(err.message || "Failed to generate key", "error");
    }
  }

  function confirmRevoke(keyId: string, label: string) {
    if (!app) return;
    Alert.alert("Revoke Key", `Revoke "${label}"? Clients using it will immediately get 401.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Revoke",
        style: "destructive",
        onPress: async () => {
          try {
            await apiRequest(`/api/admin/applications/${app.id}/keys/${keyId}/revoke`, {
              method: "POST",
            });
            pushToast("Key revoked", "info");
            loadApp();
          } catch (err: any) {
            pushToast(err.message || "Failed to revoke key", "error");
          }
        },
      },
    ]);
  }

  async function saveLimits() {
    if (!app) return;
    const parseList = (raw: string) => {
      const items = raw.split(",").map((s) => s.trim()).filter(Boolean);
      return items.length > 0 ? items : null;
    };
    setSavingLimits(true);
    try {
      await apiRequest(`/api/admin/applications/${app.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          rpm_limit: rpm ? Number(rpm) : null,
          rpd_limit: rpd ? Number(rpd) : null,
          tpd_limit: tpd ? Number(tpd) : null,
          max_concurrent: concurrent ? Number(concurrent) : null,
          allowed_providers: parseList(allowedProviders),
          allowed_models: parseList(allowedModels),
        }),
      });
      pushToast("Limits & restrictions saved", "success");
      loadApp();
    } catch (err: any) {
      pushToast(err.message || "Failed to save limits", "error");
    } finally {
      setSavingLimits(false);
    }
  }

  function confirmDeleteApp() {
    if (!app) return;
    Alert.alert("Delete Application", `Delete "${app.name}" and revoke all its API keys?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await apiRequest(`/api/admin/applications/${app.id}`, { method: "DELETE" });
            pushToast("Application deleted", "info");
            router.back();
          } catch (err: any) {
            pushToast(err.message || "Failed to delete application", "error");
          }
        },
      },
    ]);
  }

  async function copyKey() {
    if (!newKey) return;
    try {
      await Clipboard.setStringAsync(newKey);
      pushToast("Copied to clipboard", "success");
    } catch {
      pushToast("Failed to copy", "error");
    }
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.grouped }]} edges={["top"]}>
      <ScreenHeader
        title={app?.name || "Application"}
        subtitle={
          app
            ? `${app.total_requests.toLocaleString()} reqs · ${app.total_tokens.toLocaleString()} tok`
            : undefined
        }
        onBack={() => router.back()}
        right={
          app ? (
            <Pressable
              onPress={confirmDeleteApp}
              style={({ pressed }) => [styles.trashBtn, { opacity: pressed ? 0.6 : 1 }]}
              accessibilityLabel="Delete application"
            >
              <Ionicons name="trash-outline" size={20} color={colors.danger} />
            </Pressable>
          ) : null
        }
      />

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="small" color={colors.textSecondary} />
        </View>
      ) : !app ? (
        <EmptyState title="Application not found" actionLabel="Go Back" onAction={() => router.back()} />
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
          {newKey ? (
            <Card style={[styles.secretCard, { borderColor: colors.success }]}>
              <View style={styles.secretHeader}>
                <Text style={[type.label, { color: colors.success, flex: 1 }]}>
                  Save this API key now — shown once:
                </Text>
                <Pressable onPress={() => setNewKey(null)} hitSlop={8}>
                  <Ionicons name="close" size={18} color={colors.textSecondary} />
                </Pressable>
              </View>
              <Text
                selectable
                style={[
                  type.caption,
                  styles.secretCode,
                  { backgroundColor: colors.surface, color: colors.text },
                ]}
              >
                {newKey}
              </Text>
              <Button title="Copy Key" variant="secondary" size="sm" onPress={copyKey} />
            </Card>
          ) : null}

          <Card>
            <SwitchRow
              icon="power-outline"
              title="Application Enabled"
              subtitle="Disable to block all gateway requests for this app"
              value={app.is_active}
              onValueChange={toggleActive}
            />
          </Card>

          <View style={styles.sectionHeader}>
            <SectionLabel>API Keys</SectionLabel>
            <Button title="+ Generate Key" variant="secondary" size="sm" onPress={generateKey} />
          </View>
          <Card divided>
            {app.keys.map((k) => (
              <View key={k.id} style={styles.keyRow}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[type.label, { color: colors.text }]}>{k.label}</Text>
                  <Text style={[type.caption, { color: colors.textSecondary }]}>
                    {k.key_prefix}...
                  </Text>
                </View>
                <StatusBadge status={k.is_active ? "active" : "disabled"} />
                {k.is_active ? (
                  <Pressable onPress={() => confirmRevoke(k.id, k.label)} hitSlop={8}>
                    <Text style={[type.caption, { color: colors.danger, fontWeight: "600" }]}>
                      Revoke
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </Card>

          <SectionLabel>Limits & Restrictions</SectionLabel>
          <Card style={styles.limitsCard}>
            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Input
                  label="RPM Limit"
                  value={rpm}
                  onChangeText={setRpm}
                  placeholder="Unlimited"
                  keyboardType="numeric"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Input
                  label="RPD Limit"
                  value={rpd}
                  onChangeText={setRpd}
                  placeholder="Unlimited"
                  keyboardType="numeric"
                />
              </View>
            </View>
            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Input
                  label="TPD Limit"
                  value={tpd}
                  onChangeText={setTpd}
                  placeholder="Unlimited"
                  keyboardType="numeric"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Input
                  label="Max Concurrent"
                  value={concurrent}
                  onChangeText={setConcurrent}
                  placeholder="Unlimited"
                  keyboardType="numeric"
                />
              </View>
            </View>
            <Input
              label="Allowed Providers (comma-separated)"
              value={allowedProviders}
              onChangeText={setAllowedProviders}
              placeholder="Google AI, NVIDIA NIM"
              autoCapitalize="none"
            />
            <Input
              label="Allowed Models (comma-separated)"
              value={allowedModels}
              onChangeText={setAllowedModels}
              placeholder="fast-model, gemini-2.5-flash"
              autoCapitalize="none"
            />
            <Button title="Save Limits" loading={savingLimits} onPress={saveLimits} />
          </Card>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  trashBtn: { padding: 4 },
  scroll: { padding: spacing.md, paddingBottom: spacing.xl * 2, gap: spacing.sm },
  secretCard: { padding: spacing.md, gap: spacing.sm, borderWidth: 1, marginBottom: spacing.xs },
  secretHeader: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  secretCode: { fontFamily: "monospace", padding: spacing.sm + 2, borderRadius: radius.sm },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
  },
  keyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
  },
  limitsCard: { padding: spacing.md, gap: spacing.md },
  twoCol: { flexDirection: "row", gap: spacing.sm },
});
