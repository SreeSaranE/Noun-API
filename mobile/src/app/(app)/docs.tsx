import React, { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { DEFAULT_API_URL } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { useTopBarConfig } from "../../context/TopBarContext";
import { useToast } from "../../context/ToastContext";
import { useTheme } from "../../theme/ThemeContext";
import { fonts, radius, spacing, type } from "../../theme/tokens";

type LangTab = "python" | "curl" | "js";

const LANG_TABS: { key: LangTab; label: string }[] = [
  { key: "python", label: "Python" },
  { key: "curl", label: "cURL" },
  { key: "js", label: "JS" },
];

export default function DocsScreen() {
  const { colors } = useTheme();
  const { serverUrl } = useAuth();
  const { pushToast } = useToast();

  const [lang, setLang] = useState<LangTab>("python");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const baseUrl = `${serverUrl || DEFAULT_API_URL}/v1`;

  const snippets: Record<LangTab, string> = {
    python: `from openai import OpenAI

client = OpenAI(
    base_url="${baseUrl}",
    api_key="am_your_client_key_here",
)

resp = client.chat.completions.create(
    model="fast-model",
    messages=[{"role": "user", "content": "Hello!"}],
    stream=True,
)
for chunk in resp:
    print(chunk.choices[0].delta.content or "", end="")`,
    curl: `curl ${baseUrl}/chat/completions \\
  -H "Authorization: Bearer am_your_client_key_here" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "fast-model",
    "messages": [{"role": "user", "content": "Hello!"}]
  }'`,
    js: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${baseUrl}",
  apiKey: "am_your_client_key_here",
});

const res = await client.chat.completions.create({
  model: "fast-model",
  messages: [{ role: "user", content: "Hello!" }],
});
console.log(res.choices[0].message.content);`,
  };

  async function copyText(id: string, value: string) {
    try {
      await Clipboard.setStringAsync(value);
      setCopiedId(id);
      pushToast("Copied to clipboard", "success");
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopiedId(null), 1800);
    } catch {
      pushToast("Failed to copy", "error");
    }
  }

  useTopBarConfig(
    () => ({
      title: "API Docs",
      minimal: true,
    }),
    []
  );

  const tileBg = colors.surface;

  return (
    <View style={[styles.safe, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {/* Editorial Hero Header */}
        <View style={styles.heroHeader}>
          <Text style={[styles.heroTitle, { color: colors.text }]}>
            API Docs
          </Text>
          <Text style={[styles.heroSub, { color: colors.textSecondary }]}>
            OpenAI-compatible gateway quickstart
          </Text>
        </View>

        {/* Base URL Card */}
        <View
          style={[
            styles.urlCard,
            { backgroundColor: colors.card, borderColor: colors.separator },
          ]}
        >
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>
              Base URL
            </Text>
            <Pressable
              onPress={() => copyText("url", baseUrl)}
              style={({ pressed }) => [
                styles.copyPill,
                { backgroundColor: tileBg, opacity: pressed ? 0.65 : 1 },
              ]}
            >
              <Text style={[styles.copyText, { color: colors.text }]}>
                {copiedId === "url" ? "Copied" : "Copy"}
              </Text>
            </Pressable>
          </View>
          <Text
            selectable
            style={[styles.urlCode, { backgroundColor: tileBg, color: colors.text }]}
          >
            {baseUrl}
          </Text>
        </View>

        {/* Tabbed Quickstart Card */}
        <Text style={[styles.blockLabel, { color: colors.textTertiary }]}>
          Quickstart
        </Text>
        <View style={[styles.codeCard, { backgroundColor: tileBg }]}>
          <View style={styles.cardHeader}>
            <View style={[styles.segmented, { backgroundColor: colors.card }]}>
              {LANG_TABS.map((t) => {
                const active = lang === t.key;
                return (
                  <Pressable
                    key={t.key}
                    onPress={() => setLang(t.key)}
                    style={[
                      styles.segBtn,
                      active && { backgroundColor: tileBg },
                    ]}
                  >
                    <Text
                      style={[
                        styles.segText,
                        {
                          color: active ? colors.text : colors.textSecondary,
                          fontFamily: active ? fonts.semiBold : fonts.medium,
                        },
                      ]}
                    >
                      {t.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              onPress={() => copyText(lang, snippets[lang])}
              style={({ pressed }) => [
                styles.copyPill,
                { backgroundColor: colors.card, opacity: pressed ? 0.65 : 1 },
              ]}
            >
              <Text style={[styles.copyText, { color: colors.text }]}>
                {copiedId === lang ? "Copied" : "Copy"}
              </Text>
            </Pressable>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={[styles.codeScroll, { backgroundColor: colors.card }]}
          >
            <Text selectable style={[styles.codeText, { color: colors.text }]}>
              {snippets[lang]}
            </Text>
          </ScrollView>
        </View>

        {/* Endpoints */}
        <Text style={[styles.blockLabel, { color: colors.textTertiary }]}>
          Endpoints
        </Text>
        <View style={[styles.listCard, { backgroundColor: tileBg }]}>
          <View style={styles.endpointRow}>
            <View style={styles.endpointTop}>
              <View style={[styles.methodPill, { backgroundColor: colors.card }]}>
                <Text style={[styles.methodText, { color: colors.accent }]}>
                  POST
                </Text>
              </View>
              <Text style={[styles.pathText, { color: colors.text }]}>
                /v1/chat/completions
              </Text>
            </View>
            <Text style={[type.caption, { color: colors.textSecondary }]}>
              Streaming and non-streaming chat completions with key rotation and failover.
            </Text>
          </View>

          <View
            style={[
              styles.endpointRow,
              {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: colors.separator,
              },
            ]}
          >
            <View style={styles.endpointTop}>
              <View style={[styles.methodPill, { backgroundColor: colors.card }]}>
                <Text style={[styles.methodText, { color: colors.success }]}>
                  GET
                </Text>
              </View>
              <Text style={[styles.pathText, { color: colors.text }]}>
                /v1/models
              </Text>
            </View>
            <Text style={[type.caption, { color: colors.textSecondary }]}>
              Lists enabled models and aliases permitted for the authenticated am_ key.
            </Text>
          </View>
        </View>
      </ScrollView>
    </View>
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
  heroSub: {
    fontFamily: fonts.regular,
    fontSize: 14,
    marginTop: 4,
  },
  urlCard: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  cardTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 16,
    letterSpacing: -0.2,
  },
  copyPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  copyText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  urlCode: {
    fontFamily: "monospace",
    fontSize: 12,
    padding: spacing.sm + 2,
    borderRadius: radius.md,
  },
  blockLabel: {
    fontFamily: fonts.medium,
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginBottom: spacing.sm,
    marginLeft: 2,
  },
  codeCard: {
    borderRadius: 18,
    padding: spacing.md,
    gap: spacing.sm + 2,
    marginBottom: spacing.lg,
  },
  segmented: {
    flexDirection: "row",
    borderRadius: radius.md,
    padding: 3,
  },
  segBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  segText: {
    fontSize: 12,
  },
  codeScroll: {
    borderRadius: radius.md,
    padding: spacing.sm + 4,
  },
  codeText: {
    fontFamily: "monospace",
    fontSize: 12,
    lineHeight: 18,
  },
  listCard: {
    borderRadius: 18,
    overflow: "hidden",
  },
  endpointRow: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 6,
    gap: 6,
  },
  endpointTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  methodPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.sm - 2,
  },
  methodText: {
    fontFamily: fonts.bold,
    fontSize: 11,
  },
  pathText: {
    fontFamily: "monospace",
    fontSize: 13,
    fontWeight: "600",
  },
});
