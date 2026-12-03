import { useState } from "react";
import { getBackendUrl } from "../api/client";
import { ActionPill } from "../components/ui/ActionPill";
import { BlockLabel } from "../components/ui/BlockLabel";
import { Card } from "../components/ui/Card";
import { PageHeader } from "../components/ui/PageHeader";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { useToast } from "../context/ToastContext";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";

type SnippetTab = "python" | "curl" | "js" | "models";

export function DocsPage() {
  const { pushToast } = useToast();
  const baseUrl = getBackendUrl();
  const [snippetTab, setSnippetTab] = useState<SnippetTab>("python");
  const { copiedKey: copiedTarget, copy } = useCopyToClipboard<"url" | "code">();

  const snippets: Record<SnippetTab, string> = {
    python: `from openai import OpenAI

client = OpenAI(
    base_url="${baseUrl}/v1",
    api_key="am_YOUR_APPLICATION_KEY",
)

resp = client.chat.completions.create(
    model="fast-model",
    messages=[{"role": "user", "content": "Hello!"}],
    stream=True,
)
for chunk in resp:
    print(chunk.choices[0].delta.content or "", end="", flush=True)`,
    curl: `curl -X POST "${baseUrl}/v1/chat/completions" \\
  -H "Authorization: Bearer am_YOUR_APPLICATION_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "fast-model",
    "messages": [{"role": "user", "content": "Hello!"}],
    "stream": false
  }'`,
    js: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${baseUrl}/v1",
  apiKey: "am_YOUR_APPLICATION_KEY",
});

const resp = await client.chat.completions.create({
  model: "fast-model",
  messages: [{ role: "user", content: "Hello!" }],
  stream: false,
});

console.log(resp.choices[0]?.message?.content);`,
    models: `curl "${baseUrl}/v1/models" \\
  -H "Authorization: Bearer am_YOUR_APPLICATION_KEY"`,
  };

  async function handleCopy(text: string, target: "url" | "code") {
    const ok = await copy(text, target);
    if (ok) {
      pushToast("Copied to clipboard", "success");
    } else {
      pushToast("Failed to copy", "error");
    }
  }

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title="API Docs"
        subtitle="OpenAI-compatible gateway quickstart and reference"
      />

      <Card variant="bordered" className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
            Base URL
          </h2>
          <button
            type="button"
            onClick={() => handleCopy(`${baseUrl}/v1`, "url")}
            className="rounded-full bg-[var(--surface)] px-3 py-1 text-[12px] font-semibold text-[var(--text)] transition hover:opacity-80 cursor-pointer"
          >
            {copiedTarget === "url" ? "Copied" : "Copy"}
          </button>
        </div>
        <div className="select-all break-all rounded-xl bg-[var(--surface)] px-3.5 py-2.5 font-mono text-[13px] text-[var(--text)]">
          {baseUrl}/v1
        </div>
        <div className="text-[12px] text-[var(--text-secondary)]">
          Authenticate with{" "}
          <code className="font-mono text-[var(--text)]">
            Authorization: Bearer am_YOUR_APPLICATION_KEY
          </code>
        </div>
      </Card>

      <div className="space-y-2.5">
        <BlockLabel>Quickstart</BlockLabel>
        <Card variant="surface" className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedControl<SnippetTab>
              size="sm"
              variant="inverted"
              ariaLabel="Quickstart language"
              value={snippetTab}
              onChange={setSnippetTab}
              options={[
                { value: "python", label: "Python" },
                { value: "curl", label: "cURL" },
                { value: "js", label: "JS" },
                { value: "models", label: "Models" },
              ]}
            />
            <ActionPill onClick={() => handleCopy(snippets[snippetTab], "code")}>
              {copiedTarget === "code" ? "Copied" : "Copy"}
            </ActionPill>
          </div>

          <pre className="overflow-x-auto rounded-xl bg-[var(--card)] p-4 font-mono text-[12px] leading-[18px] text-[var(--text)]">
            <code>{snippets[snippetTab]}</code>
          </pre>
        </Card>
      </div>

      <div className="space-y-2.5">
        <BlockLabel>Endpoints</BlockLabel>
        <Card
          variant="surface"
          className="divide-y divide-[var(--separator)] px-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="rounded-[6px] bg-[var(--card)] px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--accent)]">
                POST
              </span>
              <code className="font-mono text-[13px] font-semibold text-[var(--text)]">
                /v1/chat/completions
              </code>
            </div>
            <span className="text-[12px] text-[var(--text-secondary)]">
              Streaming & non-streaming chat completions
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="rounded-[6px] bg-[var(--card)] px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--success)]">
                GET
              </span>
              <code className="font-mono text-[13px] font-semibold text-[var(--text)]">
                /v1/models
              </code>
            </div>
            <span className="text-[12px] text-[var(--text-secondary)]">
              List enabled gateway models & aliases
            </span>
          </div>
        </Card>
      </div>

      <div className="space-y-2.5">
        <BlockLabel>Model Resolution Order</BlockLabel>
        <Card variant="surface" className="p-4">
          <ol className="list-inside list-decimal space-y-2 text-[13px] text-[var(--text-secondary)]">
            <li>
              <strong className="font-medium text-[var(--text)]">
                Model Alias
              </strong>{" "}
              — e.g.{" "}
              <code className="rounded-[6px] bg-[var(--card)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--text)]">
                fast-model
              </code>
            </li>
            <li>
              <strong className="font-medium text-[var(--text)]">
                Provider / Model
              </strong>{" "}
              — e.g.{" "}
              <code className="rounded-[6px] bg-[var(--card)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--text)]">
                Google AI/gemini-2.5-flash
              </code>
            </li>
            <li>
              <strong className="font-medium text-[var(--text)]">
                Upstream Model Name
              </strong>{" "}
              — e.g.{" "}
              <code className="rounded-[6px] bg-[var(--card)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--text)]">
                gemini-2.5-flash
              </code>
            </li>
            <li>
              <strong className="font-medium text-[var(--text)]">
                Routing Policy Pattern
              </strong>{" "}
              — wildcard{" "}
              <code className="rounded-[6px] bg-[var(--card)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--text)]">
                fnmatch
              </code>{" "}
              rule (e.g.{" "}
              <code className="rounded-[6px] bg-[var(--card)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--text)]">
                gemini-*
              </code>
              )
            </li>
          </ol>
        </Card>
      </div>

      <div className="space-y-2.5">
        <BlockLabel>Gateway Status Codes</BlockLabel>
        <Card
          variant="surface"
          className="divide-y divide-[var(--separator)] px-4 text-[13px]"
        >
          {[
            {
              code: "401",
              meaning: "Missing, invalid, or revoked am_ application key.",
            },
            {
              code: "403",
              meaning:
                "Application disabled or not permitted for the requested provider/model.",
            },
            {
              code: "429",
              meaning:
                "Application RPM/RPD/TPD/concurrency limit exceeded, or all upstream keys rate-limited.",
            },
            {
              code: "502 / 503 / 504",
              meaning:
                "Upstream provider unavailable, circuit breaker open, or request timed out.",
            },
          ].map((row) => (
            <div
              key={row.code}
              className="flex flex-wrap items-baseline justify-between gap-3 py-3"
            >
              <code className="rounded-[6px] bg-[var(--card)] px-2 py-0.5 font-mono text-[12px] font-semibold text-[var(--text)]">
                {row.code}
              </code>
              <span className="flex-1 text-right text-[var(--text-secondary)]">
                {row.meaning}
              </span>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
