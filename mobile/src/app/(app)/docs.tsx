import React, { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { DEFAULT_API_URL } from "../../api/client";
import { Button } from "../../components/ui/Button";
import { Card, SectionLabel } from "../../components/ui/Card";
import { useAuth } from "../../context/AuthContext";
import { useTopBarConfig } from "../../context/TopBarContext";
import { useToast } from "../../context/ToastContext";
import { useTheme } from "../../theme/ThemeContext";
import { radius, spacing, type } from "../../theme/tokens";

function CodeCard({ title, code }: { title: string; code: string }) {
  const { colors } = useTheme();
  const { pushToast } = useToast();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  async function handleCopy() {
    await Clipboard.setStringAsync(code);
    setCopied(true);
    pushToast("Copied to clipboard", "success");
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), 1800);
  }

  return (
    <Card style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={[type.rowTitle, { color: colors.text, flex: 1 }]}>{title}</Text>
        <Button title={copied ? "Copied" : "Copy"} variant="secondary" size="sm" onPress={handleCopy} />
      </View>
      <Text
        selectable
        style={[
          type.caption,
          styles.codeBox,
          { backgroundColor: colors.surface, color: colors.text },
        ]}
      >
        {code}
      </Text>
    </Card>
  );
}

export default function DocsScreen() {
  const { colors } = useTheme();
  const { serverUrl } = useAuth();
  const baseUrl = `${serverUrl || DEFAULT_API_URL}/v1`;

  const pythonSnippet = `from openai import OpenAI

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
    print(chunk.choices[0].delta.content or "", end="")`;

  const curlSnippet = `curl ${baseUrl}/chat/completions \\
  -H "Authorization: Bearer am_your_client_key_here" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "fast-model",
    "messages": [{"role": "user", "content": "Hello!"}]
  }'`;

  useTopBarConfig(
    () => ({
      title: "API Docs",
      subtitle: "OpenAI-compatible gateway quickstart",
    }),
    []
  );

  return (
    <View style={[styles.safe, { backgroundColor: colors.grouped }]}>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <SectionLabel>Gateway Base URL</SectionLabel>
        <CodeCard title="OpenAI Base URL" code={baseUrl} />

        <SectionLabel>Quickstart Examples</SectionLabel>
        <View style={styles.stack}>
          <CodeCard title="Python (OpenAI SDK)" code={pythonSnippet} />
          <CodeCard title="cURL" code={curlSnippet} />
        </View>

        <SectionLabel>Endpoints</SectionLabel>
        <Card divided>
          <View style={styles.endpointRow}>
            <Text style={[type.rowTitle, { color: colors.text }]}>POST /v1/chat/completions</Text>
            <Text style={[type.caption, { color: colors.textSecondary }]}>
              Streaming & non-streaming chat completions with automatic key rotation and failover.
            </Text>
          </View>
          <View style={styles.endpointRow}>
            <Text style={[type.rowTitle, { color: colors.text }]}>GET /v1/models</Text>
            <Text style={[type.caption, { color: colors.textSecondary }]}>
              Lists enabled models and aliases permitted for the authenticated am_ key.
            </Text>
          </View>
        </Card>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: spacing.md, paddingBottom: spacing.xl * 2 },
  stack: { gap: spacing.md },
  card: { padding: spacing.md, gap: spacing.sm },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  codeBox: {
    fontFamily: "monospace",
    padding: spacing.sm + 2,
    borderRadius: radius.sm,
    lineHeight: 18,
  },
  endpointRow: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
    gap: 4,
  },
});
