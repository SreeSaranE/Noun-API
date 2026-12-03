import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { WifiOff } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { ErrorBoundary } from "./ErrorBoundary";
import { Sidebar } from "./Sidebar";

export function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const { offline, retryAuth } = useAuth();
  const location = useLocation();

  useEffect(() => {
    if (!sidebarOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSidebarOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [sidebarOpen]);

  return (
    <div className="flex min-h-screen bg-[var(--background)] text-[var(--text)]">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px] lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center gap-3 bg-[var(--background)] px-5 lg:hidden">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="flex h-9 w-9 flex-col items-center justify-center gap-[5px] rounded-lg text-[var(--text)] transition hover:bg-[var(--surface)] cursor-pointer"
            aria-label="Open menu"
          >
            <span className="h-[1.75px] w-[18px] rounded-full bg-[var(--text)]" />
            <span className="h-[1.75px] w-[18px] rounded-full bg-[var(--text)]" />
          </button>
          <img
            src="/logo-transparent.png"
            alt="Noun API"
            className="h-6 w-6 object-contain"
          />
          <span className="text-[17px] font-semibold tracking-[-0.02em] text-[var(--text)]">
            Noun API
          </span>
        </header>

        {offline && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--separator)] bg-[var(--surface)] px-5 py-2 text-[13px] text-[var(--text-secondary)]"
          >
            <span className="inline-flex items-center gap-2">
              <WifiOff className="h-3.5 w-3.5 text-[var(--warning)]" />
              Server unreachable — showing cached session.
            </span>
            <button
              type="button"
              disabled={retrying}
              onClick={async () => {
                setRetrying(true);
                await retryAuth();
                setRetrying(false);
              }}
              className="rounded-full bg-[var(--card)] px-3 py-1 text-[12px] font-semibold text-[var(--text)] transition hover:opacity-80 cursor-pointer disabled:opacity-50"
            >
              {retrying ? "Checking..." : "Retry"}
            </button>
          </div>
        )}

        <main className="mx-auto w-full max-w-6xl flex-1 px-5 pb-16 pt-2 md:px-8 md:pt-6 lg:px-10 lg:pt-8">
          <ErrorBoundary resetKey={location.pathname}>
            <div key={location.pathname} className="page-transition">
              <Outlet />
            </div>
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
