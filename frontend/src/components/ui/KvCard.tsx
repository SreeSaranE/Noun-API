import React from "react";
import { Card } from "./Card";

export interface KvRow {
  label: string;
  value: React.ReactNode;
}

interface KvCardProps {
  title?: string;
  headerAction?: React.ReactNode;
  rows: KvRow[];
  footer?: React.ReactNode;
  className?: string;
}

export function KvCard({
  title,
  headerAction,
  rows,
  footer,
  className = "",
}: KvCardProps) {
  return (
    <Card variant="bordered" className={`p-[18px] ${className}`}>
      {(title || headerAction) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {title && (
            <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
              {title}
            </h3>
          )}
          {headerAction}
        </div>
      )}
      <div className="space-y-1">
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex items-center justify-between gap-4 py-1 text-[14px]"
          >
            <span className="text-[var(--text-secondary)]">{row.label}</span>
            <span className="text-right font-medium text-[var(--text)]">
              {row.value}
            </span>
          </div>
        ))}
      </div>
      {footer && <div className="mt-4">{footer}</div>}
    </Card>
  );
}
