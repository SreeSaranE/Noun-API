import React, { useEffect, useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { useTheme } from "../../theme/ThemeContext";
import { spacing, type } from "../../theme/tokens";

export default function LoginScreen() {
  const { colors, scheme, setPreference } = useTheme();
  const { serverUrl, setupRequired, checkServer, login, setup } = useAuth();
  const { pushToast } = useToast();

  const [url, setUrl] = useState(serverUrl || "http://localhost:8000");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (serverUrl) setUrl(serverUrl);
  }, [serverUrl]);

  async function handleCheckServer() {
    if (!url.trim()) return;
    setChecking(true);
    try {
      const needsSetup = await checkServer(url);
      pushToast(
        needsSetup ? "Connected — initial setup required" : "Server connected",
        "success"
      );
    } catch (err: any) {
      pushToast(err.message || "Failed to connect to server", "error");
    } finally {
      setChecking(false);
    }
  }

  async function handleSubmit() {
    if (!url.trim() || !email.trim() || !password) {
      pushToast("Enter server URL, email, and password", "error");
      return;
    }
    setSubmitting(true);
    try {
      const needsSetup = await checkServer(url);
      if (needsSetup) {
        await setup(url, email.trim(), password);
        pushToast("Admin account created", "success");
      } else {
        await login(url, email.trim(), password);
        pushToast("Signed in", "success");
      }
    } catch (err: any) {
      pushToast(err.message || "Authentication failed", "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.grouped }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.topBar}>
            <Pressable
              onPress={() => setPreference(scheme === "dark" ? "light" : "dark")}
              style={({ pressed }) => [
                styles.themeBtn,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.separator,
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              <Ionicons
                name={scheme === "dark" ? "sunny-outline" : "moon-outline"}
                size={16}
                color={colors.textSecondary}
              />
              <Text style={[type.caption, { color: colors.textSecondary }]}>
                {scheme === "dark" ? "Light" : "Dark"}
              </Text>
            </Pressable>
          </View>

          <View style={styles.header}>
            <View style={styles.brandRow}>
              <Image
                source={require("../../../assets/icon.png")}
                style={styles.logo}
              />
              <Text style={[type.title, { color: colors.text }]}>Noun API</Text>
            </View>
            <Text style={[type.body, { color: colors.textSecondary, marginTop: 6 }]}>
              {setupRequired
                ? "Create the initial administrator account."
                : "Sign in to manage providers, keys, and applications."}
            </Text>
          </View>

          <Card style={styles.card}>
            <View style={styles.form}>
              <Input
                label="Server URL"
                value={url}
                onChangeText={setUrl}
                placeholder="https://your-gateway.onrender.com"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
              <Button
                title="Test Connection"
                variant="secondary"
                size="sm"
                loading={checking}
                onPress={handleCheckServer}
              />

              <Input
                label="Email"
                value={email}
                onChangeText={setEmail}
                placeholder="admin@example.com"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
              />
              <Input
                label="Password"
                value={password}
                onChangeText={setPassword}
                placeholder="••••••••"
                secureTextEntry
              />

              <Button
                title={setupRequired ? "Create Admin Account" : "Sign In"}
                loading={submitting}
                onPress={handleSubmit}
                style={styles.submitBtn}
              />
            </View>
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  scroll: {
    flexGrow: 1,
    justifyContent: "center",
    padding: spacing.md,
    paddingBottom: spacing.xl,
  },
  topBar: {
    alignItems: "flex-end",
    marginBottom: spacing.lg,
  },
  themeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: spacing.sm + 4,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  header: {
    marginBottom: spacing.lg,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm + 4,
  },
  logo: {
    width: 40,
    height: 40,
    borderRadius: 10,
  },
  card: {
    padding: spacing.lg,
  },
  form: {
    gap: spacing.md,
  },
  submitBtn: {
    marginTop: spacing.xs,
  },
});
