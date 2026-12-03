import React from "react";
import { ChevronLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  chips?: React.ReactNode;
  size?: "list" | "detail";
  backTo?: string;
  backLabel?: string;
  onBack?: () => void;
}

export function PageHeader({
  title,
  subtitle,
  actions,
  chips,
  size = "list",
  backTo,
  backLabel = "Back",
  onBack,
}: PageHeaderProps) {
  const navigate = useNavigate();

  function handleBack() {
    if (onBack) {
      onBack();
      return;
    }
    const routerIdx =
      (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (routerIdx > 0) {
      navigate(-1);
    } else if (backTo) {
      navigate(backTo, { replace: true });
    }
  }

  const titleClass =
    size === "detail"
      ? "text-[28px] leading-[34px] font-semibold tracking-[-0.025em] text-[var(--text)]"
      : "text-[30px] leading-[36px] font-semibold tracking-[-0.025em] text-[var(--text)]";

  return (
    <div className="space-y-3">
      {(backTo || onBack) && (
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 -ml-1.5 text-[13px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--surface)] hover:text-[var(--text)] cursor-pointer"
        >
          <ChevronLeft className="h-4 w-4" />
          <span>{backLabel}</span>
        </button>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className={titleClass}>{title}</h1>
          {subtitle && (
            <p className="mt-1 text-[14px] text-[var(--text-secondary)]">
              {subtitle}
            </p>
          )}
          {chips && (
            <div className="mt-3 flex flex-wrap items-center gap-2">{chips}</div>
          )}
        </div>
        {actions && (
          <div className="flex shrink-0 items-center gap-2">{actions}</div>
        )}
      </div>
    </div>
  );
}
