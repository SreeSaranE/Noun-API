import { AlertCircle } from "lucide-react";
import { Button } from "./Button";
import { Card } from "./Card";

export function Skeleton({ className = "h-4 w-full" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse motion-reduce:animate-none rounded-lg bg-[var(--separator)]/70 ${className}`}
    />
  );
}

export function SkeletonListCard({ rows = 3 }: { rows?: number }) {
  return (
    <Card variant="surface" className="divide-y divide-[var(--separator)] px-4">
      <div
        className="divide-y divide-[var(--separator)]"
        aria-busy="true"
        aria-label="Loading content"
      >
        {Array.from({ length: rows }).map((_, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4 py-4">
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-3 w-28" />
            </div>
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
        ))}
      </div>
    </Card>
  );
}

export function SectionError({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Card
      variant="surface"
      className="flex flex-col items-center justify-center gap-3 p-6 text-center"
    >
      <AlertCircle className="h-5 w-5 text-[var(--danger)]" />
      <p className="max-w-md text-[14px] font-medium text-[var(--danger)]">
        {message}
      </p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </Card>
  );
}
