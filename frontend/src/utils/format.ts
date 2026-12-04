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

export function summarizeAppLimits(limits: {
  rpm_limit: number | null;
  rpd_limit: number | null;
  tpd_limit: number | null;
  max_concurrent: number | null;
}): string {
  const parts: string[] = [];
  if (limits.rpm_limit) parts.push(`${limits.rpm_limit} RPM`);
  if (limits.rpd_limit) parts.push(`${formatCompact(limits.rpd_limit)} RPD`);
  if (limits.tpd_limit) parts.push(`${formatCompact(limits.tpd_limit)} TPD`);
  if (limits.max_concurrent) parts.push(`${limits.max_concurrent} conc`);
  return parts.length > 0 ? parts.join(" · ") : "Unlimited";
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
