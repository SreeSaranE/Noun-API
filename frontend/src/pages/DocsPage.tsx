import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { getBackendUrl } from "../api/client";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { PageHeader } from "../components/ui/PageHeader";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/Table";
import { useToast } from "../context/ToastContext";

function CodeBlock({ title, code }: { title: string; code: string }) {
  const { pushToast } = useToast();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      pushToast("Copied to clipboard", "success");
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      pushToast("Failed to copy", "error");
    }
  }

  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-[16px] font-semibold text-[var(--text)]">{title}</h2>
        <Button variant="secondary" size="sm" onClick={handleCopy}>
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-500" /> Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" /> Copy
            </>
          )}
        </Button>
      </div>
      <pre className="overflow-x-auto rounded-xl border border-[var(--separator)] bg-[var(--surface)] p-4 font-mono text-[13px] leading-6 text-[var(--text)]">
        <code>{code}</code>
      </pre>
    </Card>
  );
}

export function DocsPage() {
  const baseUrl = getBackendUrl();
  const curlChat = `curl -X POST "${baseUrl}/v1/chat/completions" \\
  -H "Authorization: Bearer am_YOUR_APPLICATION_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "fast-model",
    "messages": [{"role": "user", "content": "Hello!"}],
    "stream": false
  }'`;

  const curlModels = `curl "${baseUrl}/v1/models" \\
  -H "Authorization: Bearer am_YOUR_APPLICATION_KEY"`;

  const pythonExample = `from openai import OpenAI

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
    print(chunk.choices[0].delta.content or "", end="", flush=True)`;

  const jsExample = `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${baseUrl}/v1",
  apiKey: "am_YOUR_APPLICATION_KEY",
});

const resp = await client.chat.completions.create({
  model: "fast-model",
  messages: [{ role: "user", content: "Hello!" }],
  stream: false,
});

console.log(resp.choices[0]?.message?.content);`;

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader
        title="API Documentation"
        subtitle="OpenAI-compatible gateway reference, model resolution, and client SDK examples."
      />

      <Card className="divide-y divide-[var(--separator)] text-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-2 p-4">
          <span className="font-medium text-[var(--text)]">Base URL</span>
          <code className="font-mono text-[13px] text-[var(--accent)]">
            {baseUrl}/v1
          </code>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 p-4">
          <span className="font-medium text-[var(--text)]">Authentication</span>
          <code className="font-mono text-[13px] text-[var(--text-secondary)]">
            Authorization: Bearer am_YOUR_APPLICATION_KEY
          </code>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 p-4">
          <span className="font-medium text-[var(--text)]">Endpoints</span>
          <div className="flex flex-wrap gap-2 font-mono text-[12px] text-[var(--text-secondary)]">
            <span className="rounded-md bg-[var(--surface)] px-2 py-1">
              POST /v1/chat/completions
            </span>
            <span className="rounded-md bg-[var(--surface)] px-2 py-1">
              GET /v1/models
            </span>
          </div>
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="mb-2 text-[16px] font-semibold text-[var(--text)]">
          Model Resolution Order
        </h2>
        <p className="mb-3 text-[13px] text-[var(--text-secondary)]">
          Pass any of the following in the <code className="text-[var(--text)]">model</code>{" "}
          field:
        </p>
        <ol className="list-inside list-decimal space-y-1.5 text-[13px] text-[var(--text-secondary)]">
          <li>
            <strong className="text-[var(--text)]">Model Alias</strong> — e.g.{" "}
            <code className="text-[var(--accent)]">fast-model</code>
          </li>
          <li>
            <strong className="text-[var(--text)]">Provider / Model</strong> — e.g.{" "}
            <code className="text-[var(--accent)]">Google AI/gemini-2.5-flash</code>
          </li>
          <li>
            <strong className="text-[var(--text)]">Upstream Model Name</strong> — e.g.{" "}
            <code className="text-[var(--accent)]">gemini-2.5-flash</code>
          </li>
          <li>
            <strong className="text-[var(--text)]">Routing Policy Pattern</strong> — wildcard{" "}
            <code className="text-[var(--accent)]">fnmatch</code> rule (e.g.{" "}
            <code>gemini-*</code>)
          </li>
        </ol>
      </Card>

      <CodeBlock title="cURL — Chat Completions" code={curlChat} />
      <CodeBlock title="cURL — List Available Models" code={curlModels} />
      <CodeBlock title="OpenAI Python SDK (Streaming)" code={pythonExample} />
      <CodeBlock title="OpenAI JavaScript / TypeScript SDK" code={jsExample} />

      <Card className="p-5">
        <h2 className="mb-3 text-[16px] font-semibold text-[var(--text)]">
          Gateway Status Codes
        </h2>
        <Table className="text-[13px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-0">Code</TableHead>
              <TableHead className="pr-0">Meaning</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="pl-0 font-mono text-[12px]">401</TableCell>
              <TableCell className="pr-0 text-[var(--text-secondary)]">
                Missing, invalid, or revoked <code>am_</code> application key.
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell className="pl-0 font-mono text-[12px]">403</TableCell>
              <TableCell className="pr-0 text-[var(--text-secondary)]">
                Application disabled or not permitted for the requested provider/model.
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell className="pl-0 font-mono text-[12px]">429</TableCell>
              <TableCell className="pr-0 text-[var(--text-secondary)]">
                Application RPM/RPD/TPD/concurrency limit exceeded, or all upstream keys rate-limited.
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell className="pl-0 font-mono text-[12px]">502 / 503 / 504</TableCell>
              <TableCell className="pr-0 text-[var(--text-secondary)]">
                Upstream provider unavailable, circuit breaker open, or request timed out.
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
