import React from "react";

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--separator)] bg-[var(--card)] px-6 py-12 text-center">
      <div className="text-[16px] font-semibold text-[var(--text)]">{title}</div>
      {description && (
        <p className="mx-auto mt-1.5 max-w-md text-[14px] text-[var(--text-secondary)]">
          {description}
        </p>
      )}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
