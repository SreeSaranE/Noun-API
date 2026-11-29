import { NavLink } from "react-router-dom";
import {
  Activity,
  AppWindow,
  BookOpen,
  Boxes,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Moon,
  ScrollText,
  Settings,
  Sun,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";

const NAV_ITEMS = [
  { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/applications", label: "Applications", icon: AppWindow },
  { to: "/providers", label: "Providers & Keys", icon: KeyRound },
  { to: "/models", label: "Models", icon: Boxes },
  { to: "/analytics", label: "Usage Analytics", icon: Activity },
  { to: "/logs", label: "Request Logs", icon: ScrollText },
  { to: "/routing", label: "Routing", icon: GitBranch },
  { to: "/settings", label: "Settings", icon: Settings },
  { to: "/docs", label: "API Docs", icon: BookOpen },
];

interface SidebarProps {
  open: boolean;
  onClose: () => void;
}

export function Sidebar({ open, onClose }: SidebarProps) {
  const { user, logout } = useAuth();
  const { dark, toggleTheme } = useTheme();

  return (
    <aside
      className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-[var(--separator)] bg-[var(--card)] transition-transform lg:sticky lg:top-0 lg:h-screen lg:shrink-0 lg:translate-x-0 ${
        open ? "translate-x-0" : "-translate-x-full"
      }`}
    >
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--separator)] px-5">
        <div className="flex items-center gap-2.5">
          <img
            src="/logo.png"
            alt="Noun API"
            className="h-7 w-7 rounded-lg object-cover"
          />
          <span className="text-[18px] font-semibold tracking-tight text-[var(--text)]">
            Noun API
          </span>
        </div>
        <button
          className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--surface)] lg:hidden"
          onClick={onClose}
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto p-3">
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={onClose}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3 py-2.5 text-[14px] font-medium transition ${
                isActive
                  ? "bg-[var(--surface)] text-[var(--accent)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--surface)] hover:text-[var(--text)]"
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Icon
                  className={`h-4 w-4 ${
                    isActive ? "text-[var(--accent)]" : "text-[var(--text-secondary)]"
                  }`}
                />
                <span>{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="shrink-0 border-t border-[var(--separator)] p-3">
        <div className="mb-2.5 truncate px-2 text-[12px] text-[var(--text-tertiary)]">
          {user?.email}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={toggleTheme}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--separator)] px-2.5 py-1.5 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--surface)] hover:text-[var(--text)] transition"
          >
            {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            {dark ? "Light" : "Dark"}
          </button>
          <button
            onClick={logout}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--separator)] px-2.5 py-1.5 text-[13px] font-medium text-[var(--danger)] hover:bg-rose-500/10 transition"
          >
            <LogOut className="h-3.5 w-3.5" />
            Logout
          </button>
        </div>
      </div>
    </aside>
  );
}
