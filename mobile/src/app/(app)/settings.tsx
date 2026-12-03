import React, { useCallback, useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { apiRequest } from "../../api/client";
import { GlobalSettings } from "../../api/types";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { SectionError, SkeletonListCard } from "../../components/ui/Skeleton";
import { useAuth } from "../../context/AuthContext";
import { useTopBarConfig } from "../../context/TopBarContext";
import { useToast } from "../../context/ToastContext";
import { useTheme } from "../../theme/ThemeContext";
import { fonts, spacing, type } from "../../theme/tokens";
import { confirmAction } from "../../utils/confirm";

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { user, serverUrl, logout } = useAuth();
  const { pushToast } = useToast();

  const [settings, setSettings] = useState<GlobalSettings>({
    log_request_content: false,
    gateway_max_retries: 3,
    gateway_default_timeout_seconds: 60,
    gateway_default_cooldown_seconds: 60,
  });
  const [maxRetriesStr, setMaxRetriesStr] = useState("3");
  const [timeoutStr, setTimeoutStr] = useState("60");
  const [cooldownStr, setCooldownStr] = useState("60");

  const [loadingSettings, setLoadingSettings] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const syncFields = (data: GlobalSettings) => {
    setSettings(data);
    setMaxRetriesStr(String(data.gateway_max_retries));
    setTimeoutStr(String(data.gateway_default_timeout_seconds));
    setCooldownStr(String(data.gateway_default_cooldown_seconds));
  };

  const loadSettings = useCallback(async () => {
    try {
      setSettingsError(null);
      const data = await apiRequest<GlobalSettings>("/api/admin/settings");
      syncFields(data);
      setLoaded(true);
    } catch (err: any) {
      const msg = err.message || "Failed to load settings";
      setSettingsError(msg);
      pushToast(msg, "error");
    } finally {
      setLoadingSettings(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadSettings();
    setRefreshing(false);
  };

  async function toggleLogContent(next: boolean) {
    const prev = settings;
    const optimistic: GlobalSettings = { ...settings, log_request_content: next };
    setSettings(optimistic);
    try {
      const updated = await apiRequest<GlobalSettings>("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify(optimistic),
      });
      syncFields(updated);
    } catch (err: any) {
      setSettings(prev);
      pushToast(err.message || "Failed to update logging setting", "error");
    }
  }

  async function saveGatewaySettings() {
    const parseNum = (raw: string, fallback: number) => {
      const trimmed = raw.trim();
      if (trimmed === "") return fallback;
      const n = Number(trimmed);
      return Number.isNaN(n) ? fallback : n;
    };

    const payload: GlobalSettings = {
      log_request_content: settings.log_request_content,
      gateway_max_retries: parseNum(maxRetriesStr, settings.gateway_max_retries),
      gateway_default_timeout_seconds: parseNum(
        timeoutStr,
        settings.gateway_default_timeout_seconds
      ),
      gateway_default_cooldown_seconds: parseNum(
        cooldownStr,
        settings.gateway_default_cooldown_seconds
      ),
    };

    setSaving(true);
    try {
      const updated = await apiRequest<GlobalSettings>("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      syncFields(updated);
      pushToast("Settings saved", "success");
    } catch (err: any) {
      pushToast(err.message || "Failed to save settings", "error");
    } finally {
      setSaving(false);
    }
  }

  function confirmSignOut() {
    confirmAction(
      "Sign Out",
      "Sign out of this server on this device?",
      () => {
        logout();
      },
      "Sign Out"
    );
  }

  useTopBarConfig(
    () => ({
      title: "Settings",
      minimal: true,
    }),
    []
  );

  const tileBg = colors.surface;

  return (
    <KeyboardAvoidingView
      style={[styles.safe, { backgroundColor: colors.background }]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={insets.top + 52}
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.textSecondary}
          />
        }
      >
        {/* Editorial Hero Header */}
        <View style={styles.heroHeader}>
          <Text style={[styles.heroTitle, { color: colors.text }]}>
            Settings
          </Text>
        </View>

        <Text style={[styles.blockLabel, { color: colors.textTertiary }]}>
          Gateway
        </Text>

        {loadingSettings && !loaded ? (
          <SkeletonListCard rows={3} />
        ) : settingsError && !loaded ? (
          <SectionError message={settingsError} onRetry={loadSettings} />
        ) : (
          <>
            {/* Optimistic Logging Switch Card */}
            <View
              style={[
                styles.statusCard,
                { backgroundColor: colors.card, borderColor: colors.separator },
              ]}
            >
              <View style={styles.switchRow}>
                <View style={styles.switchLeft}>
                  <Text style={[styles.switchTitle, { color: colors.text }]}>
                    Log request content
                  </Text>
                  <Text style={[type.caption, { color: colors.textSecondary }]}>
                    Store request and response JSON in logs
                  </Text>
                </View>
                <Switch
                  value={settings.log_request_content}
                  onValueChange={toggleLogContent}
                  accessibilityLabel="Log request content"
                  trackColor={{ false: colors.separator, true: colors.accent }}
                />
              </View>
            </View>

            {/* Gateway Defaults Form */}
            <View style={[styles.formCard, { backgroundColor: tileBg }]}>
              <Input
                label="Default Max Retries"
                value={maxRetriesStr}
                onChangeText={setMaxRetriesStr}
                keyboardType="numeric"
                placeholder="3"
              />
              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Timeout (sec)"
                    value={timeoutStr}
                    onChangeText={setTimeoutStr}
                    keyboardType="numeric"
                    placeholder="60"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Input
                    label="429 Cooldown (sec)"
                    value={cooldownStr}
                    onChangeText={setCooldownStr}
                    keyboardType="numeric"
                    placeholder="60"
                  />
                </View>
              </View>
              <Button
                title="Save Defaults"
                loading={saving}
                onPress={saveGatewaySettings}
              />
            </View>
          </>
        )}

        {/* Account Section */}
        <Text style={[styles.blockLabel, { color: colors.textTertiary }]}>
          Account
        </Text>
        <View
          style={[
            styles.accountCard,
            { backgroundColor: colors.card, borderColor: colors.separator },
          ]}
        >
          <View style={styles.kvRow}>
            <Text style={[styles.kvKey, { color: colors.textSecondary }]}>
              Signed in as
            </Text>
            <Text
              style={[styles.kvVal, { color: colors.text }]}
              numberOfLines={1}
            >
              {user?.email || "—"}
            </Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={[styles.kvKey, { color: colors.textSecondary }]}>
              Server
            </Text>
            <Text
              style={[styles.kvVal, { color: colors.textSecondary }]}
              numberOfLines={1}
            >
              {serverUrl || "—"}
            </Text>
          </View>
          <Button
            title="Sign Out"
            variant="danger"
            onPress={confirmSignOut}
            style={{ marginTop: spacing.sm }}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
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
  },
  heroTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.8,
  },
  blockLabel: {
    fontFamily: fonts.medium,
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginBottom: spacing.sm,
    marginLeft: 2,
  },
  statusCard: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  switchLeft: {
    flex: 1,
    gap: 2,
  },
  switchTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 15,
  },
  formCard: {
    borderRadius: 18,
    padding: spacing.md,
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  twoCol: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  accountCard: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    gap: spacing.xs,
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
    flex: 1,
    textAlign: "right",
  },
});
