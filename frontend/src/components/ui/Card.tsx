import React from "react";

export type CardVariant = "surface" | "bordered";

interface CardProps {
  children: React.ReactNode;
  variant?: CardVariant;
  className?: string;
}

const VARIANT_CLASSES: Record<CardVariant, string> = {
  surface: "rounded-[18px] bg-[var(--surface)]",
  bordered:
    "rounded-[18px] border border-[var(--separator)] bg-[var(--card)]",
};

export function Card({
  children,
  variant = "surface",
  className = "",
}: CardProps) {
  return (
    <div className={`${VARIANT_CLASSES[variant]} ${className}`}>
      {children}
    </div>
  );
}
