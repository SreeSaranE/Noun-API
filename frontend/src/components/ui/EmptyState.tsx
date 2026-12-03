import React from "react";

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="rounded-[18px] bg-[var(--surface)] px-6 py-12 text-center">
      <div className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--text)]">
        {title}
      </div>
      {description && (
        <p className="mx-auto mt-1.5 max-w-sm text-[14px] text-[var(--text-secondary)]">
          {description}
        </p>
      )}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}
