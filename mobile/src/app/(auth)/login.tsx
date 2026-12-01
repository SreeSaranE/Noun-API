import React, { useEffect, useRef, useState } from "react";
import {
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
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

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const [url, setUrl] = useState(serverUrl || DEFAULT_API_URL);
  const [showServerUrl, setShowServerUrl] = useState(false);
  const [urlError, setUrlError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    if (serverUrl) setUrl(serverUrl);
  }, [serverUrl]);

  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

    const showSub = Keyboard.addListener(showEvent, () => {
      setKeyboardVisible(true);
      requestAnimationFrame(() => {
        scrollRef.current?.scrollToEnd({ animated: true });
      });
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardVisible(false);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  function scrollFormIntoView() {
    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 80);
  }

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
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[
            styles.scroll,
            keyboardVisible && styles.scrollKeyboardOpen,
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
        >
          <View style={styles.container}>
            <View style={styles.header}>
              <Image source={require("../../../assets/icon.png")} style={styles.logo} />
              <Text style={[type.title, styles.title, { color: colors.text }]}>Noun API</Text>
              <Text style={[type.body, styles.subtitle, { color: colors.textSecondary }]}>
                {setupRequired
                  ? "Create your administrator account"
                  : "Sign in to your gateway"}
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
                    onFocus={scrollFormIntoView}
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
                  onFocus={scrollFormIntoView}
                  placeholder="admin@example.com"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  textContentType="emailAddress"
                  keyboardType="email-address"
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => passwordRef.current?.focus()}
                />

                <Input
                  inputRef={passwordRef}
                  label="Password"
                  value={password}
                  onChangeText={setPassword}
                  onFocus={scrollFormIntoView}
                  placeholder="••••••••"
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="password"
                  textContentType="password"
                  returnKeyType="done"
                  onSubmitEditing={handleSubmit}
                  right={
                    <Pressable
                      onPress={() => setShowPassword((prev) => !prev)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={showPassword ? "Hide password" : "Show password"}
                      style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
                    >
                      <Ionicons
                        name={showPassword ? "eye-off-outline" : "eye-outline"}
                        size={20}
                        color={colors.textSecondary}
                      />
                    </Pressable>
                  }
                />

                <Button
                  title={setupRequired ? "Create Admin Account" : "Sign In"}
                  loading={submitting}
                  onPress={handleSubmit}
                  style={styles.submitBtn}
                />
              </View>
            </Card>
          </View>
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
    padding: spacing.lg,
  },
  scrollKeyboardOpen: {
    justifyContent: "flex-start",
    paddingTop: spacing.xl,
    paddingBottom: spacing.xl * 2,
  },
  container: {
    width: "100%",
    maxWidth: 420,
    alignSelf: "center",
  },
  header: {
    alignItems: "center",
    marginBottom: spacing.lg,
  },
  logo: {
    width: 48,
    height: 48,
    borderRadius: 12,
    marginBottom: spacing.sm + 2,
  },
  title: {
    textAlign: "center",
  },
  subtitle: {
    marginTop: 4,
    textAlign: "center",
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
