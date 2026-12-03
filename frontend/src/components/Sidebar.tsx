import { useEffect, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  Activity,
  AppWindow,
  BookOpen,
  Boxes,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  LogOut,
  ScrollText,
  Settings,
  X,
} from "lucide-react";
import { getBackendUrl, onBackendUrlChange } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { ConfirmDialog } from "./ConfirmDialog";
import { StatusDot } from "./ui/StatusDot";

const NAV_GROUPS = [
  {
    label: "Gateway",
    items: [
      { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
      { to: "/applications", label: "Applications", icon: AppWindow },
      { to: "/providers", label: "Providers", icon: KeyRound },
      { to: "/models", label: "Models", icon: Boxes },
      { to: "/routing", label: "Routing", icon: GitBranch },
      { to: "/logs", label: "Logs", icon: ScrollText },
      { to: "/analytics", label: "Analytics", icon: Activity },
    ],
  },
  {
    label: "System",
    items: [
      { to: "/settings", label: "Settings", icon: Settings },
      { to: "/docs", label: "API Docs", icon: BookOpen },
    ],
  },
];

function formatHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url.replace(/^https?:\/\//, "");
  }
}

interface SidebarProps {
  open: boolean;
  onClose: () => void;
}

export function Sidebar({ open, onClose }: SidebarProps) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [backendUrl, setBackendUrl] = useState(() => getBackendUrl());

  useEffect(() => {
    return onBackendUrlChange(setBackendUrl);
  }, []);

  const serverHost = formatHost(backendUrl);

  return (
    <>
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[260px] flex-col border-r border-[var(--separator)] bg-[var(--background)] transition-transform motion-reduce:transition-none lg:sticky lg:top-0 lg:h-screen lg:shrink-0 lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-[58px] shrink-0 items-center justify-between px-5">
          <div className="flex items-center gap-2.5">
            <img
              src="/logo-transparent.png"
              alt="Noun API"
              className="h-[26px] w-[26px] object-contain"
            />
            <span className="text-[18px] font-semibold tracking-[-0.025em] text-[var(--text)]">
              Noun API
            </span>
          </div>
          <button
            type="button"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface)] lg:hidden cursor-pointer"
            onClick={onClose}
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-2">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              <div className="mb-1.5 px-3 text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map(({ to, label, icon: Icon, end }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={end}
                    onClick={onClose}
                    className={({ isActive }) =>
                      `flex min-h-[42px] items-center justify-between gap-3 rounded-xl px-3.5 py-2 text-[14px] tracking-[-0.005em] transition ${
                        isActive
                          ? "bg-[var(--surface)] font-semibold text-[var(--text)]"
                          : "font-medium text-[var(--text-secondary)] hover:bg-[var(--surface)]/60 hover:text-[var(--text)]"
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span className="flex items-center gap-3">
                          <Icon
                            strokeWidth={isActive ? 2.1 : 1.75}
                            className={`h-[18px] w-[18px] ${
                              isActive
                                ? "text-[var(--text)]"
                                : "text-[var(--text-secondary)]"
                            }`}
                          />
                          <span>{label}</span>
                        </span>
                        {isActive && (
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 rounded-full bg-[var(--text)]"
                          />
                        )}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="shrink-0 space-y-2 p-3">
          <button
            type="button"
            onClick={() => {
              onClose();
              navigate("/settings");
            }}
            className="w-full rounded-[18px] bg-[var(--surface)] px-3.5 py-3 text-left transition hover:opacity-90 cursor-pointer"
          >
            <div className="truncate text-[13px] font-medium text-[var(--text)]">
              {user?.email}
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
              <StatusDot tone="success" size="sm" />
              <span className="truncate font-mono text-[11px]">{serverHost}</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setConfirmLogout(true)}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--surface)] px-2.5 py-2 text-[12px] font-medium text-[var(--danger)] transition hover:opacity-80 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      <ConfirmDialog
        open={confirmLogout}
        title="Sign Out"
        description="Sign out of the Noun API admin console?"
        confirmLabel="Sign Out"
        onConfirm={() => {
          setConfirmLogout(false);
          logout();
        }}
        onCancel={() => setConfirmLogout(false)}
      />
    </>
  );
}
