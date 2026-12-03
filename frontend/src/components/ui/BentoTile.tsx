import React from "react";
import { Card } from "./Card";

interface BentoTileProps {
  label: string;
  value: React.ReactNode;
  unit?: string;
  caption?: React.ReactNode;
  className?: string;
}

export function BentoTile({
  label,
  value,
  unit,
  caption,
  className = "",
}: BentoTileProps) {
  return (
    <Card
      variant="surface"
      className={`flex min-h-[116px] flex-col justify-between p-4 ${className}`}
    >
      <div className="text-[14px] font-medium tracking-[-0.01em] text-[var(--text-secondary)]">
        {label}
      </div>
      <div className="mt-4">
        <div className="flex items-baseline gap-1.5">
          <span className="text-[28px] leading-tight font-normal tracking-[-0.03em] text-[var(--text)] tabular-nums">
            {value}
          </span>
          {unit && (
            <span className="text-[14px] text-[var(--text-secondary)]">
              {unit}
            </span>
          )}
        </div>
        {caption && (
          <div className="mt-1 text-[12px] text-[var(--text-tertiary)]">
            {caption}
          </div>
        )}
      </div>
    </Card>
  );
}
