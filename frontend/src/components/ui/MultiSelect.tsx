import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";

export interface MultiSelectOption {
  value: string;
  label: string;
  subtitle?: string;
}

interface MultiSelectProps {
  options: MultiSelectOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  emptyText?: string;
  searchable?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  id?: string;
}

export function MultiSelect({
  options,
  selected,
  onChange,
  placeholder = "Select...",
  emptyText = "No options available",
  searchable = true,
  disabled = false,
  ariaLabel,
  id,
}: MultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const listboxId = useId();

  const labelMap = useMemo(
    () => new Map(options.map((o) => [o.value, o.label])),
    [options]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q) ||
        (o.subtitle?.toLowerCase().includes(q) ?? false)
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) {
      setActiveIndex(-1);
      return;
    }
    setActiveIndex(filteredOptions.length > 0 ? 0 : -1);
  }, [open, filteredOptions.length]);

  useEffect(() => {
    if (open && activeIndex >= 0) {
      optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
    }
  }, [open, activeIndex]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDownCapture = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDownCapture, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDownCapture, true);
    };
  }, [open]);

  function toggleValue(val: string) {
    if (selected.includes(val)) {
      onChange(selected.filter((item) => item !== val));
    } else {
      onChange([...selected, val]);
    }
  }

  function handleNavigationKey(e: React.KeyboardEvent) {
    if (disabled) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (filteredOptions.length > 0) {
        setActiveIndex((prev) => (prev + 1) % filteredOptions.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (filteredOptions.length > 0) {
        setActiveIndex((prev) =>
          prev <= 0 ? filteredOptions.length - 1 : prev - 1
        );
      }
    } else if (e.key === "Home" && open && filteredOptions.length > 0) {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === "End" && open && filteredOptions.length > 0) {
      e.preventDefault();
      setActiveIndex(filteredOptions.length - 1);
    } else if (e.key === "Enter" || e.key === " ") {
      if (e.target instanceof HTMLInputElement) {
        if (e.key === "Enter" && open && activeIndex >= 0) {
          e.preventDefault();
          const opt = filteredOptions[activeIndex];
          if (opt) toggleValue(opt.value);
        }
        return;
      }
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else if (activeIndex >= 0 && filteredOptions[activeIndex]) {
        toggleValue(filteredOptions[activeIndex].value);
      }
    }
  }

  const activeOptionId =
    open && activeIndex >= 0 && filteredOptions[activeIndex]
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  return (
    <div ref={containerRef} className="relative w-full">
      <div
        id={id}
        ref={triggerRef}
        role="combobox"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || undefined}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-activedescendant={activeOptionId}
        aria-label={ariaLabel}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        onKeyDown={handleNavigationKey}
        className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border border-[var(--separator)] bg-[var(--surface)] px-3 py-1.5 text-left text-[14px] text-[var(--text)] transition focus:border-[var(--accent)] focus:outline-none ${
          disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
        }`}
      >
        <div className="flex flex-1 flex-wrap items-center gap-1.5">
          {selected.length === 0 ? (
            <span className="text-[var(--text-tertiary)]">{placeholder}</span>
          ) : (
            selected.map((val) => {
              const label = labelMap.get(val) ?? val;
              return (
                <span
                  key={val}
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--pill)] px-2 py-0.5 text-[12px] font-medium text-[var(--text)]"
                >
                  <span className="max-w-[180px] truncate">{label}</span>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`Remove ${label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleValue(val);
                    }}
                    className="rounded p-0.5 text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer disabled:cursor-not-allowed"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
            })
          )}
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </div>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-multiselectable="true"
          className="absolute left-0 right-0 z-40 mt-1.5 overflow-hidden rounded-xl border border-[var(--separator)] bg-[var(--card)] shadow-lg dark:shadow-none"
        >
          {searchable && options.length > 5 && (
            <div className="flex items-center gap-2 border-b border-[var(--separator)] px-3 py-2">
              <Search className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleNavigationKey}
                placeholder="Filter..."
                className="w-full bg-transparent text-[13px] text-[var(--text)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
              />
            </div>
          )}

          <div className="max-h-56 overflow-y-auto py-1">
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-[13px] text-[var(--text-secondary)]">
                {emptyText}
              </div>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = selected.includes(opt.value);
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={opt.value}
                    id={`${listboxId}-opt-${idx}`}
                    ref={(el) => {
                      optionRefs.current[idx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => toggleValue(opt.value)}
                    className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[13px] transition cursor-pointer ${
                      isActive
                        ? "bg-[var(--surface)]"
                        : "hover:bg-[var(--surface)]"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-[var(--text)]">
                        {opt.label}
                      </div>
                      {opt.subtitle && (
                        <div className="truncate text-[11px] text-[var(--text-tertiary)]">
                          {opt.subtitle}
                        </div>
                      )}
                    </div>
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        isSelected
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--separator)]"
                      }`}
                    >
                      {isSelected && <Check className="h-3 w-3" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
