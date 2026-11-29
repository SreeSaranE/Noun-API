import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { apiRequest } from "../../api/client";
import { GlobalSettings } from "../../api/types";
import { Button } from "../../components/ui/Button";
import { Card, NavRow, SectionLabel, SwitchRow } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { ScreenHeader } from "../../components/ui/ScreenHeader";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { useTheme } from "../../theme/ThemeContext";
import { ThemePreference, radius, spacing, type } from "../../theme/tokens";

export default function SettingsScreen() {
  const router = useRouter();
  const { colors, preference, setPreference } = useTheme();
  const { user, serverUrl, logout } = useAuth();
  const { pushToast } = useToast();

  const [settings, setSettings] = useState<GlobalSettings>({
    log_request_content: false,
    gateway_max_retries: 3,
    gateway_default_timeout_seconds: 60,
    gateway_default_cooldown_seconds: 60,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiRequest<GlobalSettings>("/api/admin/settings")
      .then(setSettings)
      .catch((err) => pushToast(err.message || "Failed to load settings", "error"));
  }, [pushToast]);

  async function saveGatewaySettings() {
    setSaving(true);
    try {
      const updated = await apiRequest<GlobalSettings>("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify(settings),
      });
      setSettings(updated);
      pushToast("Settings saved", "success");
    } catch (err: any) {
      pushToast(err.message || "Failed to save settings", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.grouped }]} edges={["top"]}>
      <ScreenHeader title="Settings" onBack={() => router.back()} />

      <ScrollView contentContainerStyle={styles.scroll}>
        <SectionLabel>Configuration</SectionLabel>
        <Card divided>
          <NavRow
            icon="cube-outline"
            title="Models"
            subtitle="Manage upstream models and aliases"
            onPress={() => router.push("/models")}
          />
          <NavRow
            icon="git-branch-outline"
            title="Routing Policies"
            subtitle="Pattern matching and retry budgets"
            onPress={() => router.push("/routing")}
          />
        </Card>

        <SectionLabel>Gateway Defaults</SectionLabel>
        <Card>
          <SwitchRow
            icon="document-text-outline"
            title="Log Request Content"
            subtitle="Store request/response JSON in logs"
            value={settings.log_request_content}
            onValueChange={(v) => setSettings({ ...settings, log_request_content: v })}
          />
          <View style={[styles.gatewayFields, { borderTopColor: colors.separator }]}>
            <Input
              label="Default Max Retries"
              value={String(settings.gateway_max_retries)}
              onChangeText={(v) =>
                setSettings({ ...settings, gateway_max_retries: Number(v) || 0 })
              }
              keyboardType="numeric"
            />
            <Input
              label="Gateway Timeout (seconds)"
              value={String(settings.gateway_default_timeout_seconds)}
              onChangeText={(v) =>
                setSettings({
                  ...settings,
                  gateway_default_timeout_seconds: Number(v) || 60,
                })
              }
              keyboardType="numeric"
            />
            <Input
              label="Default 429 Cooldown (seconds)"
              value={String(settings.gateway_default_cooldown_seconds)}
              onChangeText={(v) =>
                setSettings({
                  ...settings,
                  gateway_default_cooldown_seconds: Number(v) || 60,
                })
              }
              keyboardType="numeric"
            />
            <Button title="Save Settings" loading={saving} onPress={saveGatewaySettings} />
          </View>
        </Card>

        <SectionLabel>Appearance</SectionLabel>
        <Card style={styles.themeCard}>
          <View style={styles.themeRow}>
            {(["system", "light", "dark"] as ThemePreference[]).map((opt) => {
              const active = preference === opt;
              return (
                <Pressable
                  key={opt}
                  onPress={() => setPreference(opt)}
                  style={[
                    styles.themeChip,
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
                        textTransform: "capitalize",
                      },
                    ]}
                  >
                    {opt}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Card>

        <SectionLabel>Account</SectionLabel>
        <Card style={styles.accountCard}>
          <Text style={[type.label, { color: colors.text }]}>{user?.email}</Text>
          <Text style={[type.caption, { color: colors.textSecondary }]}>
            Server: {serverUrl}
          </Text>
          <Button
            title="Sign Out"
            variant="danger"
            onPress={logout}
            style={{ marginTop: spacing.xs }}
          />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: spacing.md, paddingBottom: spacing.xl * 2 },
  gatewayFields: {
    padding: spacing.md,
    gap: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  themeCard: { padding: spacing.md },
  themeRow: { flexDirection: "row", gap: spacing.sm },
  themeChip: {
    flex: 1,
    alignItems: "center",
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  accountCard: { padding: spacing.md, gap: spacing.xs + 2 },
});
