import { useRef } from "react";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  count?: number;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  size?: "sm" | "md";
  variant?: "default" | "inverted";
  fullWidth?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel = "Filter options",
  size = "md",
  variant = "default",
  fullWidth = false,
  className = "",
}: SegmentedControlProps<T>) {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const buttonPadding =
    size === "sm" ? "px-2.5 py-1 text-[12px]" : "px-3 py-1.5 text-[13px]";

  const trackBg =
    variant === "inverted" ? "bg-[var(--card)]" : "bg-[var(--surface)]";
  const activeBg =
    variant === "inverted"
      ? "bg-[var(--surface)] text-[var(--text)]"
      : "bg-[var(--card)] text-[var(--text)]";

  function handleKeyDown(e: React.KeyboardEvent, idx: number) {
    if (options.length === 0) return;
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") {
      nextIdx = (idx + 1) % options.length;
    } else if (e.key === "ArrowLeft") {
      nextIdx = (idx - 1 + options.length) % options.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = options.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      onChange(options[nextIdx].value);
      tabRefs.current[nextIdx]?.focus();
    }
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`${fullWidth ? "flex w-full" : "inline-flex shrink-0"} items-center rounded-xl p-[3px] ${trackBg} ${className}`}
    >
      {options.map((opt, idx) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            tabIndex={selected ? 0 : -1}
            aria-selected={selected}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`${fullWidth ? "flex-1" : ""} whitespace-nowrap rounded-[9px] font-medium transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${buttonPadding} ${
              selected
                ? activeBg
                : "text-[var(--text-secondary)] hover:text-[var(--text)]"
            }`}
          >
            {opt.label}
            {opt.count !== undefined && (
              <span className="ml-1.5 text-[11px] text-[var(--text-tertiary)]">
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
