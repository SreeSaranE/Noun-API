import React from "react";

interface BlockLabelProps {
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export function BlockLabel({
  children,
  action,
  className = "",
}: BlockLabelProps) {
  return (
    <div className={`flex items-center justify-between gap-3 ${className}`}>
      <h2 className="text-[12px] font-medium uppercase tracking-[0.05em] text-[var(--text-tertiary)]">
        {children}
      </h2>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
