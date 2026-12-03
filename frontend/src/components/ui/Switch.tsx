import { useId } from "react";

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  ariaLabel?: string;
  size?: "sm" | "md";
  id?: string;
}

export function Switch({
  checked,
  onChange,
  disabled = false,
  label,
  ariaLabel,
  size = "md",
  id,
}: SwitchProps) {
  const autoId = useId();
  const switchId = id || autoId;

  const trackSize = size === "sm" ? "h-5 w-9" : "h-6 w-11";
  const thumbSize = size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4";
  const translate =
    size === "sm"
      ? checked
        ? "translate-x-4"
        : "translate-x-0.5"
      : checked
      ? "translate-x-5"
      : "translate-x-1";

  const control = (
    <button
      id={switchId}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel || label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex shrink-0 items-center rounded-full transition-colors motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card)] disabled:cursor-not-allowed disabled:opacity-50 ${trackSize} ${
        checked ? "bg-[var(--accent)]" : "bg-[var(--separator)]"
      }`}
    >
      <span
        className={`inline-block transform rounded-full bg-white shadow-xs transition-transform motion-reduce:transition-none ${thumbSize} ${translate}`}
      />
    </button>
  );

  if (!label) return control;

  return (
    <div className="inline-flex items-center gap-2.5">
      {control}
      <label
        htmlFor={switchId}
        className="cursor-pointer select-none text-[14px] text-[var(--text)]"
      >
        {label}
      </label>
    </div>
  );
}
