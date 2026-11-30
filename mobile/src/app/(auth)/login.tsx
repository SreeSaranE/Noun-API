import React, { useEffect, useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { checkServerAvailable, DEFAULT_API_URL } from "../../api/client";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { useTheme } from "../../theme/ThemeContext";
import { spacing, type } from "../../theme/tokens";

export default function LoginScreen() {
  const { colors } = useTheme();
  const { serverUrl, setupRequired, checkServer, login, setup } = useAuth();
  const { pushToast } = useToast();

  const [url, setUrl] = useState(serverUrl || DEFAULT_API_URL);
  const [showServerUrl, setShowServerUrl] = useState(false);
  const [urlError, setUrlError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (serverUrl) setUrl(serverUrl);
  }, [serverUrl]);

  async function handleSubmit() {
    const targetUrl = (showServerUrl ? url : serverUrl || DEFAULT_API_URL)
      .trim()
      .replace(/\/+$/, "");

    if (!email.trim() || !password) {
      pushToast("Enter email and password", "error");
      return;
    }

    if (!/^https?:\/\/.+/i.test(targetUrl)) {
      setShowServerUrl(true);
      setUrlError("Enter a valid http:// or https:// Server URL.");
      pushToast("Enter a valid Server URL", "error");
      return;
    }

    setSubmitting(true);
    setUrlError("");
    try {
      const available = await checkServerAvailable(targetUrl);
      if (!available) {
        setShowServerUrl(true);
        setUrl(targetUrl);
        setUrlError("Server is unreachable. Please update the Server URL and try again.");
        pushToast("Server is unreachable. Update Server URL.", "error");
        return;
      }

      const needsSetup = await checkServer(targetUrl);
      if (needsSetup) {
        await setup(targetUrl, email.trim(), password);
        pushToast("Admin account created", "success");
      } else {
        await login(targetUrl, email.trim(), password);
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
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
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
              {showServerUrl && (
                <Input
                  label="Server URL"
                  value={url}
                  onChangeText={(text) => {
                    setUrl(text);
                    if (urlError) setUrlError("");
                  }}
                  placeholder={DEFAULT_API_URL}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  error={urlError || undefined}
                />
              )}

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
