import React, { useId } from "react";
import { ChevronDown } from "lucide-react";

const FIELD_BASE =
  "h-10 w-full rounded-lg border border-[var(--separator)] bg-[var(--surface)] px-3 text-[14px] text-[var(--text)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none transition";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: string;
  rightSlot?: React.ReactNode;
}

export function Input({
  className = "",
  error,
  rightSlot,
  id,
  ...props
}: InputProps) {
  const autoId = useId();
  const errorId = `${id || autoId}-error`;
  const borderClass = error
    ? "border-[var(--danger)] focus:border-[var(--danger)]"
    : "";

  if (!error && !rightSlot) {
    return (
      <input
        id={id}
        className={`${FIELD_BASE} ${borderClass} ${className}`}
        {...props}
      />
    );
  }

  return (
    <div className="w-full">
      <div className="relative">
        <input
          id={id}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? errorId : undefined}
          className={`${FIELD_BASE} ${borderClass} ${rightSlot ? "pr-10" : ""} ${className}`}
          {...props}
        />
        {rightSlot && (
          <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center">
            {rightSlot}
          </div>
        )}
      </div>
      {error && (
        <p id={errorId} className="mt-1 text-[12px] text-[var(--danger)]">
          {error}
        </p>
      )}
    </div>
  );
}

export function Select({
  className = "",
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className={`relative ${className || "w-full"}`}>
      <select className={`${FIELD_BASE} appearance-none pr-9`} {...props}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
    </div>
  );
}

export function FieldLabel({
  children,
  className = "",
  htmlFor,
}: {
  children: React.ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className={`block text-[13px] font-medium text-[var(--text-secondary)] ${className}`}
    >
      {children}
    </label>
  );
}
