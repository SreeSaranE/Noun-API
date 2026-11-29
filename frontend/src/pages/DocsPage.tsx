import { API_BASE_URL } from "../api/client";
import { Card } from "../components/ui/Card";
import { PageHeader } from "../components/ui/PageHeader";

export function DocsPage() {
  const curlExample = `curl -X POST "${API_BASE_URL}/v1/chat/completions" \\
  -H "Authorization: Bearer am_YOUR_APPLICATION_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "fast-model",
    "messages": [{"role": "user", "content": "Hello!"}],
    "stream": false
  }'`;

  const pythonExample = `from openai import OpenAI

client = OpenAI(
    base_url="${API_BASE_URL}/v1",
    api_key="am_YOUR_APPLICATION_KEY",
)

resp = client.chat.completions.create(
    model="fast-model",
    messages=[{"role": "user", "content": "Hello!"}],
    stream=True,
)
for chunk in resp:
    print(chunk.choices[0].delta.content or "", end="")`;

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader
        title="API Documentation"
        subtitle="Connect any OpenAI-compatible client using an application API key."
      />

      <Card className="divide-y divide-[var(--separator)] text-[14px]">
        <div className="p-4">
          <strong className="text-[var(--text)]">Base URL:</strong>{" "}
          <code className="text-[var(--accent)]">{API_BASE_URL}/v1</code>
        </div>
        <div className="p-4">
          <strong className="text-[var(--text)]">Authentication:</strong>{" "}
          <code className="text-[var(--text-secondary)]">Authorization: Bearer am_...</code>
        </div>
        <div className="p-4">
          <strong className="text-[var(--text)]">Supported Endpoints:</strong>{" "}
          <code className="text-[var(--text-secondary)]">POST /v1/chat/completions</code>,{" "}
          <code className="text-[var(--text-secondary)]">GET /v1/models</code>
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 text-[18px] font-semibold text-[var(--text)]">
          cURL Example
        </h2>
        <pre className="overflow-x-auto rounded-xl border border-[var(--separator)] bg-[var(--surface)] p-4 text-[13px] text-[var(--text)]">
          {curlExample}
        </pre>
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 text-[18px] font-semibold text-[var(--text)]">
          OpenAI Python SDK (Streaming)
        </h2>
        <pre className="overflow-x-auto rounded-xl border border-[var(--separator)] bg-[var(--surface)] p-4 text-[13px] text-[var(--text)]">
          {pythonExample}
        </pre>
      </Card>
    </div>
  );
}
