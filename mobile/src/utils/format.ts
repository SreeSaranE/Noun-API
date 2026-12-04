export function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

export function formatAdapter(adapter: string): string {
  if (adapter === "gemini") return "Google Gemini";
  if (adapter === "nvidia_nim") return "NVIDIA NIM";
  return adapter.replace(/_/g, " ");
}

export function formatStrategy(strategy: string): string {
  if (strategy === "round_robin") return "Round Robin";
  if (strategy === "least_recently_used") return "Least Recently Used";
  if (strategy === "lowest_usage") return "Lowest Usage";
  if (strategy === "random") return "Random";
  if (strategy === "priority") return "Priority";
  return strategy.replace(/_/g, " ");
}

export function formatKeyTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

export function formatPayloadForDisplay(payload: Record<string, unknown>): string {
  return JSON.stringify(
    payload,
    (_key, value) => {
      if (
        typeof value === "string" &&
        value.startsWith("data:") &&
        value.includes(";base64,") &&
        value.length > 160
      ) {
        return `${value.slice(0, 64)}... [base64 omitted, ${value.length} chars]`;
      }
      return value;
    },
    2
  );
}
