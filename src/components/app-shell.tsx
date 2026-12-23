"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  Bell,
  Building2,
  CalendarDays,
  CheckSquare,
  Crown,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  Sun,
  Users,
  X,
} from "lucide-react";
import { useWorkspace } from "@/components/workspace-provider";
import { Avatar } from "@/components/ui/avatar";
import { Button, Select } from "@/components/ui/primitives";
import { StarMark } from "@/components/ui/star-mark";
import { GlobalSearchModal } from "@/components/global-search";
import { QuickAddTaskModal } from "@/components/quick-add-task";
import { TaskDetailDrawer } from "@/components/task-detail-drawer";
import { cn, ROLE_META } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/my-work", label: "My Work", icon: CheckSquare },
  { href: "/team", label: "Team", icon: Users },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const {
    profile,
    team,
    workspaces,
    switchingWorkspace,
    switchWorkspace,
    projects,
    unreadCount,
    openSearch,
    openQuickAdd,
  } = useWorkspace();

  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  const activeProjects = projects
    .filter((p) => p.status === "active" || p.status === "planning")
    .slice(0, 6);

  const currentProjectId = pathname.startsWith("/projects/")
    ? pathname.split("/")[2]
    : null;
  const currentProject = currentProjectId
    ? projects.find((p) => p.id === currentProjectId) ?? null
    : null;
  const currentSection =
    NAV_ITEMS.find((item) =>
      item.href === "/"
        ? pathname === "/"
        : pathname === item.href || pathname.startsWith(`${item.href}/`)
    )?.label ?? "Workspace";

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const sidebarContent = (isMobile = false) => (
    <div className="flex h-full flex-col bg-[var(--surface)] border-r border-[var(--border)]">
      {/* Brand / Active Project header */}
      <div className="flex h-15 items-center justify-between px-3.5 border-b border-[var(--border)] shrink-0">
        <Link
          href={currentProject ? `/projects/${currentProject.id}` : "/"}
          className="flex items-center gap-2.5 min-w-0"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-[#EDE2CF] shadow-xs">
            <StarMark className="h-4 w-4" />
          </div>
          {!collapsed || isMobile ? (
            <div className="min-w-0">
              <div className="truncate font-display text-xl font-semibold leading-none tracking-tight text-[var(--text)]">
                {currentProject ? currentProject.name : "Thinkdo"}
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-[var(--text-subtle)]">
                {currentProject ? (
                  <>
                    <span
                      className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: currentProject.color || "#67343A" }}
                    />
                    <span className="truncate">Active Project</span>
                  </>
                ) : (
                  <span className="truncate">{currentSection}</span>
                )}
              </div>
            </div>
          ) : null}
        </Link>
        {isMobile ? (
          <button
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1.5 text-[var(--text-subtle)] hover:bg-[var(--surface-hover)] cursor-pointer"
            aria-label="Close menu"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            onClick={() => setCollapsed((c) => !c)}
            className="hidden lg:inline-flex rounded-lg p-1.5 text-[var(--text-subtle)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)] cursor-pointer"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      {/* Workspace switcher */}
      <div className="px-2.5 pt-2.5 shrink-0">
        {!collapsed || isMobile ? (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/50 px-2.5 py-1.5">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
              <Building2 className="h-3 w-3 text-[var(--accent-text)]" />
              <span>Workspace</span>
            </div>
            {workspaces.length > 1 ? (
              <Select
                value={team.id}
                disabled={switchingWorkspace}
                onChange={(e) => void switchWorkspace(e.target.value)}
                aria-label="Switch workspace"
                className="mt-1 h-7 border-0 bg-transparent px-0 text-xs font-semibold text-[var(--text)] shadow-none focus:ring-0"
              >
                {workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.name}
                  </option>
                ))}
              </Select>
            ) : (
              <div className="mt-0.5 truncate text-xs font-semibold text-[var(--text)]">
                {team.name}
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            title={`Workspace: ${team.name}`}
            className="flex w-full items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/50 p-2 text-[var(--accent-text)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <Building2 className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Primary nav */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
        {[
          ...NAV_ITEMS,
          ...(profile.is_super_admin
            ? [{ href: "/super-admin", label: "Super Admin", icon: Crown }]
            : []),
        ].map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={true}
              onClick={() => setMobileOpen(false)}
              title={collapsed && !isMobile ? item.label : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors border-l-2",
                active
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                  : "border-transparent text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]",
                collapsed && !isMobile ? "justify-center px-0 border-l-0" : ""
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed || isMobile ? (
                <>
                  <span className="flex-1 truncate">{item.label}</span>
                  {item.href === "/notifications" && unreadCount > 0 ? (
                    <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--accent)] px-1.5 text-[10px] font-semibold text-white tabular-nums">
                      {unreadCount > 99 ? "99+" : unreadCount}
                    </span>
                  ) : null}
                </>
              ) : null}
            </Link>
          );
        })}

        {/* Active Projects quick links */}
        {(!collapsed || isMobile) && activeProjects.length > 0 ? (
          <div className="pt-5">
            <div className="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
              Active Projects
            </div>
            <div className="space-y-0.5">
              {activeProjects.map((proj) => {
                const href = `/projects/${proj.id}`;
                const active = pathname === href;
                return (
                  <Link
                    key={proj.id}
                    href={href}
                    prefetch={true}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                      active
                        ? "bg-[var(--surface-muted)] text-[var(--text)]"
                        : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
                    )}
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: proj.color || "#2563eb" }}
                    />
                    <span className="truncate">{proj.name}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ) : null}
      </nav>

      {/* Current user footer */}
      <div className="border-t border-[var(--border)] p-2.5 shrink-0">
        <div
          className={cn(
            "flex items-center gap-2.5 rounded-lg p-1.5",
            collapsed && !isMobile ? "justify-center" : ""
          )}
        >
          <Avatar user={profile} size="sm" />
          {!collapsed || isMobile ? (
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-[var(--text)]">
                {profile.full_name}
              </div>
              <div className="truncate text-[11px] text-[var(--text-subtle)]">
                {profile.is_super_admin ? "Super Admin" : ROLE_META[profile.role].label}
              </div>
            </div>
          ) : null}
          {!collapsed || isMobile ? (
            <button
              onClick={handleLogout}
              title="Sign out"
              aria-label="Sign out"
              className="rounded-md p-1.5 text-[var(--text-subtle)] hover:bg-[var(--surface-hover)] hover:text-red-500 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen w-full overflow-x-clip bg-[var(--bg)]">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "hidden lg:block sticky top-0 h-screen shrink-0 transition-[width] duration-200",
          collapsed ? "w-16" : "w-60"
        )}
      >
        {sidebarContent(false)}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 h-full w-64 max-w-[82vw] shadow-2xl">
            {sidebarContent(true)}
          </aside>
        </div>
      ) : null}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">
        <header className="sticky top-0 z-30 flex h-15 w-full min-w-0 items-center gap-2 sm:gap-3 border-b border-[var(--border)] bg-[var(--surface)]/92 px-3 sm:px-4 lg:px-6 backdrop-blur-md">
          <button
            onClick={() => setMobileOpen(true)}
            className="lg:hidden shrink-0 rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] cursor-pointer"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>

          {/* Search trigger */}
          <button
            onClick={openSearch}
            className="flex h-9 min-w-0 flex-1 sm:max-w-sm items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 sm:px-3 text-xs text-[var(--text-subtle)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
          >
            <Search className="h-3.5 w-3.5 shrink-0" />
            <span className="flex-1 min-w-0 text-left truncate">
              <span className="hidden sm:inline">Search projects, tasks, people...</span>
              <span className="sm:hidden">Search...</span>
            </span>
            <kbd className="hidden sm:inline-flex shrink-0 items-center rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-subtle)]">
              Ctrl K
            </kbd>
          </button>

          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Button
              size="sm"
              onClick={() => openQuickAdd()}
              className="gap-1 px-2.5 sm:px-3 shrink-0"
              aria-label="Quick add task"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Quick Add Task</span>
            </Button>

            <button
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)] cursor-pointer"
              aria-label="Toggle theme"
              title="Toggle light/dark theme"
            >
              {mounted && resolvedTheme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

            <Link
              href="/notifications"
              className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 ? (
                <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white tabular-nums">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              ) : null}
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Global overlays */}
      <GlobalSearchModal />
      <QuickAddTaskModal />
      <TaskDetailDrawer />
    </div>
  );
}
