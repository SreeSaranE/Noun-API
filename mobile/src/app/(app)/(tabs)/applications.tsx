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
import * as Clipboard from "expo-clipboard";
import Ionicons from "@expo/vector-icons/Ionicons";
import { apiRequest } from "../../../api/client";
import { ApplicationItem } from "../../../api/types";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { EmptyState } from "../../../components/ui/EmptyState";
import { Input } from "../../../components/ui/Input";
import { ScreenHeader } from "../../../components/ui/ScreenHeader";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import { useToast } from "../../../context/ToastContext";
import { useTheme } from "../../../theme/ThemeContext";
import { radius, spacing, type } from "../../../theme/tokens";

export default function ApplicationsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { pushToast } = useToast();

  const [apps, setApps] = useState<ApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newSecretKey, setNewSecretKey] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [rpmLimit, setRpmLimit] = useState("");
  const [creating, setCreating] = useState(false);

  const loadApps = useCallback(async () => {
    try {
      setError(null);
      const data = await apiRequest<ApplicationItem[]>("/api/admin/applications");
      setApps(data);
    } catch (err: any) {
      const msg = err.message || "Failed to load applications";
      setError(msg);
      pushToast(msg, "error");
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadApps();
  }, [loadApps]);

  useFocusEffect(
    useCallback(() => {
      loadApps();
    }, [loadApps])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadApps();
    setRefreshing(false);
  };

  async function handleCreate() {
    if (!name.trim()) {
      pushToast("Enter an application name", "error");
      return;
    }
    setCreating(true);
    try {
      const created = await apiRequest<ApplicationItem & { generated_api_key: string }>(
        "/api/admin/applications",
        {
          method: "POST",
          body: JSON.stringify({
            name: name.trim(),
            description: description.trim() || null,
            rpm_limit: rpmLimit ? Number(rpmLimit) : null,
          }),
        }
      );
      setNewSecretKey(created.generated_api_key);
      setName("");
      setDescription("");
      setRpmLimit("");
      setModalOpen(false);
      pushToast("Application created", "success");
      loadApps();
    } catch (err: any) {
      pushToast(err.message || "Failed to create application", "error");
    } finally {
      setCreating(false);
    }
  }

  async function copySecret() {
    if (!newSecretKey) return;
    try {
      await Clipboard.setStringAsync(newSecretKey);
      pushToast("API key copied to clipboard", "success");
    } catch {
      pushToast("Failed to copy key", "error");
    }
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.grouped }]} edges={["top"]}>
      <ScreenHeader
        title="Applications"
        subtitle={`${apps.length} client app${apps.length === 1 ? "" : "s"}`}
        right={<Button title="Create" size="sm" onPress={() => setModalOpen(true)} />}
      />

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="small" color={colors.textSecondary} />
        </View>
      ) : error && apps.length === 0 ? (
        <EmptyState
          title="Could not load applications"
          description={error}
          actionLabel="Retry"
          onAction={loadApps}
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
          {newSecretKey ? (
            <Card style={[styles.secretCard, { borderColor: colors.success }]}>
              <View style={styles.secretHeader}>
                <Text style={[type.label, { color: colors.success, flex: 1 }]}>
                  Save this API key now — shown once:
                </Text>
                <Pressable onPress={() => setNewSecretKey(null)} hitSlop={8}>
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
                {newSecretKey}
              </Text>
              <Button title="Copy Key" variant="secondary" size="sm" onPress={copySecret} />
            </Card>
          ) : null}

          {apps.length === 0 ? (
            <EmptyState
              title="No applications registered"
              description="Create an application to generate an am_ client API key."
              actionLabel="Create Application"
              onAction={() => setModalOpen(true)}
            />
          ) : (
            <Card divided>
              {apps.map((app) => (
                <Pressable
                  key={app.id}
                  onPress={() => router.push(`/app/${app.id}`)}
                  style={({ pressed }) => [styles.row, { opacity: pressed ? 0.65 : 1 }]}
                >
                  <View style={styles.rowLeft}>
                    <Text style={[type.rowTitle, { color: colors.text }]} numberOfLines={1}>
                      {app.name}
                    </Text>
                    <Text style={[type.caption, { color: colors.textSecondary }]}>
                      {app.total_requests.toLocaleString()} reqs ·{" "}
                      {app.total_tokens.toLocaleString()} tok
                      {app.rpm_limit ? ` · ${app.rpm_limit} RPM` : ""}
                    </Text>
                  </View>
                  <View style={styles.rowRight}>
                    <StatusBadge status={app.is_active ? "active" : "disabled"} />
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={colors.textTertiary}
                    />
                  </View>
                </Pressable>
              ))}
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
              Create Application
            </Text>
            <View style={styles.form}>
              <Input
                label="Application Name"
                value={name}
                onChangeText={setName}
                placeholder="e.g. Mobile Assistant"
              />
              <Input
                label="Description (optional)"
                value={description}
                onChangeText={setDescription}
                placeholder="Short description"
              />
              <Input
                label="RPM Limit (optional)"
                value={rpmLimit}
                onChangeText={setRpmLimit}
                placeholder="Unlimited"
                keyboardType="numeric"
              />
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
  scroll: { padding: spacing.md, paddingBottom: spacing.xl * 2, gap: spacing.md },
  secretCard: { padding: spacing.md, gap: spacing.sm, borderWidth: 1 },
  secretHeader: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  secretCode: {
    fontFamily: "monospace",
    padding: spacing.sm + 2,
    borderRadius: radius.sm,
  },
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
  sheetActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
});
