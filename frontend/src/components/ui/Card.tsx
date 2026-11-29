import React from "react";

interface CardProps {
  children: React.ReactNode;
  className?: string;
}

export function Card({ children, className = "" }: CardProps) {
  return (
    <div
      className={`rounded-2xl border border-[var(--separator)] bg-[var(--card)] shadow-[var(--card-shadow)] ${className}`}
    >
      {children}
    </div>
  );
}

export function SectionLabel({
  children,
  className = "",
}: {
  children: string;
  className?: string;
}) {
  return (
    <h2
      className={`text-[13px] font-medium uppercase tracking-[0.5px] text-[var(--text-secondary)] ${className}`}
    >
      {children}
    </h2>
  );
}
