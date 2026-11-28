import { API_BASE_URL } from "../api/client";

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
    <div className="space-y-6 max-w-4xl">
      <h1 className="text-2xl font-bold">API Documentation</h1>

      <div className="rounded-xl border border-slate-800 bg-slate-900 p-5 space-y-2 text-sm">
        <div><strong>Base URL:</strong> <code>{API_BASE_URL}/v1</code></div>
        <div><strong>Authentication:</strong> <code>Authorization: Bearer am_...</code></div>
        <div><strong>Supported Endpoints:</strong> <code>POST /v1/chat/completions</code>, <code>GET /v1/models</code></div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
        <h2 className="mb-2 text-base font-semibold">cURL Example</h2>
        <pre className="overflow-x-auto rounded-lg bg-slate-950 p-4 text-xs text-slate-200">
          {curlExample}
        </pre>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
        <h2 className="mb-2 text-base font-semibold">OpenAI Python SDK (Streaming)</h2>
        <pre className="overflow-x-auto rounded-lg bg-slate-950 p-4 text-xs text-slate-200">
          {pythonExample}
        </pre>
      </div>
    </div>
  );
}
