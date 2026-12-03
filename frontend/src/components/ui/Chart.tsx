import React, { createContext, useContext, useId } from "react";
import { Legend, ResponsiveContainer, Tooltip } from "recharts";

export type ChartConfig = Record<
  string,
  {
    label?: React.ReactNode;
    color?: string;
  }
>;

const ChartContext = createContext<{ config: ChartConfig } | null>(null);

function useChart() {
  const ctx = useContext(ChartContext);
  if (!ctx) {
    throw new Error("useChart must be used inside a <ChartContainer />");
  }
  return ctx;
}

interface ChartContainerProps extends React.HTMLAttributes<HTMLDivElement> {
  config: ChartConfig;
  ariaLabel?: string;
  children: React.ReactElement;
}

export function ChartContainer({
  id,
  config,
  ariaLabel,
  className = "",
  children,
  ...props
}: ChartContainerProps) {
  const uniqueId = useId();
  const chartId = `chart-${id || uniqueId.replace(/:/g, "")}`;

  const colorVars = Object.entries(config).reduce<Record<string, string>>(
    (acc, [key, item]) => {
      if (item.color) {
        acc[`--color-${key}`] = item.color;
      }
      return acc;
    },
    {}
  );

  return (
    <ChartContext.Provider value={{ config }}>
      <div
        data-chart={chartId}
        role={ariaLabel ? "img" : undefined}
        aria-label={ariaLabel}
        style={colorVars as React.CSSProperties}
        className={`flex w-full justify-center text-[12px] [&_.recharts-cartesian-axis-tick_text]:fill-[var(--text-secondary)] [&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-[var(--separator)] [&_.recharts-curve.recharts-tooltip-cursor]:stroke-[var(--separator)] [&_.recharts-rectangle.recharts-tooltip-cursor]:fill-[var(--surface)] [&_.recharts-surface]:outline-none ${className}`}
        {...props}
      >
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  );
}

export const ChartTooltip = Tooltip;
export const ChartLegend = Legend;

interface TooltipPayloadItem {
  name?: string;
  dataKey?: string | number;
  value?: number | string;
  color?: string;
  payload?: Record<string, unknown>;
}

interface ChartTooltipContentProps {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string;
  hideLabel?: boolean;
  indicator?: "dot" | "line";
  labelFormatter?: (label: string) => React.ReactNode;
  valueFormatter?: (value: number | string, key: string) => React.ReactNode;
}

export function ChartTooltipContent({
  active,
  payload,
  label,
  hideLabel = false,
  indicator = "dot",
  labelFormatter,
  valueFormatter,
}: ChartTooltipContentProps) {
  const { config } = useChart();

  if (!active || !payload?.length) {
    return null;
  }

  const formattedLabel = labelFormatter && label ? labelFormatter(label) : label;

  return (
    <div className="min-w-[140px] rounded-xl border border-[var(--separator)] bg-[var(--card)] px-3 py-2 text-[12px] text-[var(--text)] shadow-lg">
      {!hideLabel && formattedLabel && (
        <div className="mb-1.5 font-medium text-[var(--text)]">{formattedLabel}</div>
      )}
      <div className="space-y-1">
        {payload.map((item, idx) => {
          const key = String(item.dataKey ?? item.name ?? idx);
          const itemConfig = config[key];
          const itemColor = item.color || itemConfig?.color || "var(--accent)";
          const displayLabel = itemConfig?.label ?? item.name ?? key;
          const displayValue =
            valueFormatter && item.value !== undefined
              ? valueFormatter(item.value, key)
              : typeof item.value === "number"
                ? item.value.toLocaleString()
                : item.value;

          return (
            <div key={key} className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                <span
                  className={
                    indicator === "line"
                      ? "h-2.5 w-1 shrink-0 rounded-full"
                      : "h-2.5 w-2.5 shrink-0 rounded-[3px]"
                  }
                  style={{ backgroundColor: itemColor }}
                />
                <span>{displayLabel}</span>
              </div>
              <span className="font-mono font-medium tabular-nums text-[var(--text)]">
                {displayValue}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface LegendPayloadItem {
  dataKey?: string | number;
  value?: string;
  color?: string;
}

export function ChartLegendContent({
  payload,
}: {
  payload?: LegendPayloadItem[];
}) {
  const { config } = useChart();

  if (!payload?.length) {
    return null;
  }

  return (
    <div className="flex items-center justify-center gap-4 pt-3 text-[12px] text-[var(--text-secondary)]">
      {payload.map((item, idx) => {
        const key = String(item.dataKey ?? item.value ?? idx);
        const itemConfig = config[key];
        const color = item.color || itemConfig?.color || "var(--accent)";
        const label = itemConfig?.label ?? item.value ?? key;

        return (
          <div key={key} className="flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
              style={{ backgroundColor: color }}
            />
            <span>{label}</span>
          </div>
        );
      })}
    </div>
  );
}
