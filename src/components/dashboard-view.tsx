"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Bell,
  CalendarClock,
  CheckCircle2,
  Clock,
  FolderKanban,
  ListTodo,
  Loader2,
  Plus,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/workspace-provider";
import { Avatar, AvatarStack } from "@/components/ui/avatar";
import { Badge, Button, Card, ProgressBar } from "@/components/ui/primitives";
import {
  cn,
  formatActionLabel,
  formatActivityValue,
  formatShortDate,
  isDateDueToday,
  isDateInNextDays,
  isDateOverdue,
  PROJECT_STATUS_META,
  TASK_PRIORITY_META,
  TASK_STATUS_META,
} from "@/lib/utils";
import type { ActivityLog, NotificationItem, Project, Task } from "@/types/database";

interface DashboardTask extends Task {
  assignee_ids: string[];
  project_name: string;
  project_color: string;
}

export function DashboardView() {
  const supabase = React.useMemo(() => createClient(), []);
  const { profile, members, projects, dataVersion, openTask, openQuickAdd } =
    useWorkspace();

  const [loading, setLoading] = React.useState(true);
  const [tasks, setTasks] = React.useState<DashboardTask[]>([]);
  const [activities, setActivities] = React.useState<ActivityLog[]>([]);
  const [notifications, setNotifications] = React.useState<NotificationItem[]>([]);

  const memberMap = React.useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const projectMap = React.useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const taskMap = React.useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  const loadData = React.useCallback(async () => {
    const [tasksRes, assigneesRes, actRes, notifRes] = await Promise.all([
      supabase
        .from("tasks")
        .select("*")
        .eq("team_id", profile.team_id)
        .order("due_date", { ascending: true, nullsFirst: false }),
      supabase.from("task_assignees").select("task_id, user_id").eq("team_id", profile.team_id),
      supabase
        .from("activity_logs")
        .select("*")
        .eq("team_id", profile.team_id)
        .order("created_at", { ascending: false })
        .limit(12),
      supabase
        .from("notifications")
        .select("*")
        .eq("user_id", profile.id)
        .order("created_at", { ascending: false })
        .limit(6),
    ]);

    const assMap = new Map<string, string[]>();
    for (const row of assigneesRes.data ?? []) {
      const list = assMap.get(row.task_id) ?? [];
      list.push(row.user_id);
      assMap.set(row.task_id, list);
    }

    const enriched: DashboardTask[] = ((tasksRes.data ?? []) as Task[]).map((t) => {
      const proj = projectMap.get(t.project_id);
      return {
        ...t,
        assignee_ids: assMap.get(t.id) ?? [],
        project_name: proj?.name || "Project",
        project_color: proj?.color || "#2563eb",
      };
    });

    setTasks(enriched);
    setActivities((actRes.data ?? []) as ActivityLog[]);
    setNotifications((notifRes.data ?? []) as NotificationItem[]);
    setLoading(false);
  }, [supabase, profile.team_id, profile.id, projectMap]);

  React.useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  const activeProjects = projects.filter((p) => p.status === "active");
  const totalTasks = tasks.length;
  const completedTasks = tasks.filter((t) => t.status === "completed").length;
  const inProgressTasks = tasks.filter((t) => t.status === "in_progress").length;
  const pendingTasks = tasks.filter(
    (t) => t.status === "backlog" || t.status === "to_do" || t.status === "under_review" || t.status === "blocked"
  ).length;
  const overdueTasks = tasks.filter((t) => isDateOverdue(t.due_date, t.status));
  const dueTodayTasks = tasks.filter((t) => t.status !== "completed" && isDateDueToday(t.due_date));

  const todaysPriorities = tasks
    .filter(
      (t) =>
        t.status !== "completed" &&
        (isDateDueToday(t.due_date) ||
          isDateOverdue(t.due_date, t.status) ||
          t.priority === "urgent")
    )
    .sort((a, b) => TASK_PRIORITY_META[a.priority].rank - TASK_PRIORITY_META[b.priority].rank)
    .slice(0, 7);

  const upcomingTasks = tasks
    .filter(
      (t) =>
        t.status !== "completed" &&
        t.due_date &&
        !isDateDueToday(t.due_date) &&
        !isDateOverdue(t.due_date, t.status) &&
        isDateInNextDays(t.due_date, 7)
    )
    .slice(0, 7);

  const getProjectStats = (project: Project) => {
    const pTasks = tasks.filter((t) => t.project_id === project.id);
    const done = pTasks.filter((t) => t.status === "completed").length;
    const pct = pTasks.length > 0 ? Math.round((done / pTasks.length) * 100) : project.status === "completed" ? 100 : 0;
    return { total: pTasks.length, done, pct };
  };

  const kpis = [
    { label: "Active Projects", value: activeProjects.length, icon: FolderKanban, color: "text-[#67343A] dark:text-[#ECD0D3]" },
    { label: "Total Tasks", value: totalTasks, icon: ListTodo, color: "text-[#524036] dark:text-[#D4BE9D]" },
    { label: "Completed", value: completedTasks, icon: CheckCircle2, color: "text-[#3E5C45] dark:text-[#A3C2A8]" },
    { label: "In Progress", value: inProgressTasks, icon: Loader2, color: "text-[#9A704F] dark:text-[#D4A477]" },
    { label: "Pending", value: pendingTasks, icon: Clock, color: "text-[#785B42] dark:text-[#C8B297]" },
    { label: "Due Today", value: dueTodayTasks.length, icon: CalendarClock, color: "text-[#7A494E] dark:text-[#E5BFC3]" },
    { label: "Overdue", value: overdueTasks.length, icon: AlertCircle, color: "text-[#67343A] dark:text-[#E28D96]" },
  ];

  const firstName = profile.full_name.split(" ")[0];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--text)]">
            Welcome back, {firstName}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-subtle)]">
            Live snapshot of team priorities, active projects, and upcoming deadlines.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/my-work">
            <Button variant="outline" size="sm">
              View My Work
            </Button>
          </Link>
          <Button size="sm" onClick={() => openQuickAdd()}>
            <Plus className="h-4 w-4" />
            Add Task
          </Button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <Card key={item.label} className="p-3.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                  {item.label}
                </span>
                <Icon className={cn("h-3.5 w-3.5 shrink-0", item.color)} />
              </div>
              <div className="mt-2 font-display text-3xl font-semibold tracking-tight text-[var(--text)] tabular-nums">
                {loading ? "—" : item.value}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left 2 columns */}
        <div className="lg:col-span-2 space-y-5">
          {/* A. Today's Priorities */}
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  Today&apos;s Priorities
                </h2>
                <p className="text-xs text-[var(--text-subtle)]">
                  Urgent, overdue, and due-today tasks needing attention
                </p>
              </div>
              <Link
                href="/my-work"
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)] hover:underline"
              >
                Work Planner <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
            <div className="divide-y divide-[var(--border)]">
              {todaysPriorities.length === 0 ? (
                <div className="px-5 py-8 text-center text-xs text-[var(--text-subtle)]">
                  All clear for today. No overdue or urgent tasks waiting.
                </div>
              ) : (
                todaysPriorities.map((t) => {
                  const overdue = isDateOverdue(t.due_date, t.status);
                  const assignees = t.assignee_ids
                    .map((id) => memberMap.get(id))
                    .filter((u): u is NonNullable<typeof u> => Boolean(u));
                  return (
                    <button
                      key={t.id}
                      onClick={() => openTask(t.id)}
                      className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                    >
                      <span
                        className={cn(
                          "h-2 w-2 shrink-0 rounded-full",
                          TASK_PRIORITY_META[t.priority].dot
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-[var(--text)]">
                          {t.title}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--text-subtle)]">
                          <span
                            className="inline-block h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: t.project_color }}
                          />
                          <span className="truncate">{t.project_name}</span>
                        </div>
                      </div>
                      <div className="hidden sm:flex items-center">
                        <AvatarStack users={assignees} max={3} />
                      </div>
                      <Badge className={TASK_STATUS_META[t.status].badgeClass}>
                        {TASK_STATUS_META[t.status].label}
                      </Badge>
                      <span
                        className={cn(
                          "shrink-0 w-20 text-right text-xs tabular-nums",
                          overdue
                            ? "font-semibold text-red-600 dark:text-red-400"
                            : "text-[var(--text-subtle)]"
                        )}
                      >
                        {formatShortDate(t.due_date)}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </Card>

          {/* B. Upcoming Next 7 Days */}
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  Upcoming Tasks (Next 7 Days)
                </h2>
                <p className="text-xs text-[var(--text-subtle)]">
                  Scheduled milestones and deliverables on the horizon
                </p>
              </div>
              <Link
                href="/calendar"
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)] hover:underline"
              >
                Calendar <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
            <div className="divide-y divide-[var(--border)]">
              {upcomingTasks.length === 0 ? (
                <div className="px-5 py-8 text-center text-xs text-[var(--text-subtle)]">
                  No additional tasks due in the next 7 days.
                </div>
              ) : (
                upcomingTasks.map((t) => {
                  const assignees = t.assignee_ids
                    .map((id) => memberMap.get(id))
                    .filter((u): u is NonNullable<typeof u> => Boolean(u));
                  return (
                    <button
                      key={t.id}
                      onClick={() => openTask(t.id)}
                      className="flex w-full items-center gap-3 px-5 py-2.5 text-left hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-[var(--text)]">
                          {t.title}
                        </div>
                        <div className="text-[11px] text-[var(--text-subtle)] truncate">
                          {t.project_name}
                        </div>
                      </div>
                      <AvatarStack users={assignees} max={2} />
                      <Badge className={TASK_PRIORITY_META[t.priority].badgeClass}>
                        {TASK_PRIORITY_META[t.priority].label}
                      </Badge>
                      <span className="shrink-0 w-20 text-right text-xs text-[var(--text-subtle)] tabular-nums">
                        {formatShortDate(t.due_date)}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </Card>

          {/* C. Active Projects */}
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  Recent & Active Projects
                </h2>
                <p className="text-xs text-[var(--text-subtle)]">
                  Completion progress calculated from live tasks and subtasks
                </p>
              </div>
              <Link
                href="/projects"
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)] hover:underline"
              >
                All Projects <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4">
              {projects.filter((p) => p.status !== "archived").length === 0 ? (
                <div className="sm:col-span-2 rounded-xl border border-dashed border-[var(--border-strong)] p-8 text-center space-y-2.5">
                  <FolderKanban className="mx-auto h-7 w-7 text-[var(--text-subtle)]" />
                  <p className="text-sm font-medium text-[var(--text)]">
                    No projects yet
                  </p>
                  <p className="text-xs text-[var(--text-subtle)]">
                    Create your first project to organize major tasks, subtasks, and deadlines.
                  </p>
                  <Link href="/projects" className="inline-block pt-1">
                    <Button size="sm">
                      <Plus className="h-4 w-4" />
                      Create First Project
                    </Button>
                  </Link>
                </div>
              ) : (
                projects
                  .filter((p) => p.status !== "archived")
                  .slice(0, 4)
                  .map((proj) => {
                  const stats = getProjectStats(proj);
                  const owner = proj.owner_id ? memberMap.get(proj.owner_id) : null;
                  return (
                    <Link
                      key={proj.id}
                      href={`/projects/${proj.id}`}
                      className="block rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 hover:border-[var(--border-strong)] transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: proj.color }}
                          />
                          <h3 className="truncate text-sm font-semibold text-[var(--text)]">
                            {proj.name}
                          </h3>
                        </div>
                        <Badge className={PROJECT_STATUS_META[proj.status].badgeClass}>
                          {PROJECT_STATUS_META[proj.status].label}
                        </Badge>
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-xs text-[var(--text-subtle)]">
                        {proj.objective || proj.description}
                      </p>
                      <div className="mt-4 space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-[var(--text-subtle)] tabular-nums">
                            {stats.done}/{stats.total} tasks completed
                          </span>
                          <span className="font-semibold text-[var(--text)] tabular-nums">
                            {stats.pct}%
                          </span>
                        </div>
                        <ProgressBar value={stats.pct} color={proj.color} />
                      </div>
                      <div className="mt-3 flex items-center justify-between text-[11px] text-[var(--text-subtle)]">
                        <div className="flex items-center gap-1.5">
                          <Avatar user={owner} size="xs" />
                          <span>{owner?.full_name.split(" ")[0] || "Unassigned"}</span>
                        </div>
                        <span className="tabular-nums">
                          Due {formatShortDate(proj.due_date)}
                        </span>
                      </div>
                    </Link>
                  );
                })
              )}
            </div>
          </Card>
        </div>

        {/* Right column */}
        <div className="space-y-5">
          {/* E. Recent Notifications */}
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3.5">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-[var(--text-subtle)]" />
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  Recent Notifications
                </h2>
              </div>
              <Link
                href="/notifications"
                className="text-xs font-medium text-[var(--accent-text)] hover:underline"
              >
                View all
              </Link>
            </div>
            <div className="divide-y divide-[var(--border)]">
              {notifications.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-[var(--text-subtle)]">
                  You&apos;re all caught up.
                </div>
              ) : (
                notifications.map((n) => (
                  <button
                    key={n.id}
                    onClick={() => (n.task_id ? openTask(n.task_id) : undefined)}
                    className={cn(
                      "flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors",
                      n.task_id ? "hover:bg-[var(--surface-hover)] cursor-pointer" : "",
                      !n.is_read ? "bg-[var(--accent-soft)]/50" : ""
                    )}
                  >
                    <span
                      className={cn(
                        "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
                        !n.is_read ? "bg-[var(--accent)]" : "bg-transparent"
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[var(--text)]">
                        {n.title}
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-xs text-[var(--text-subtle)]">
                        {n.body}
                      </div>
                      <div className="mt-1 text-[10px] text-[var(--text-subtle)]">
                        {new Date(n.created_at).toLocaleString()}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </Card>

          {/* D. Team Activity */}
          <Card className="overflow-hidden">
            <div className="border-b border-[var(--border)] px-4 py-3.5">
              <h2 className="text-sm font-semibold text-[var(--text)]">
                Team Activity
              </h2>
              <p className="text-xs text-[var(--text-subtle)]">
                Real-time workspace updates
              </p>
            </div>
            <div className="divide-y divide-[var(--border)]">
              {activities.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-[var(--text-subtle)]">
                  No recent activity yet.
                </div>
              ) : (
                activities.map((a) => {
                  const actor = a.actor_id ? memberMap.get(a.actor_id) : null;
                  const taskTitle = a.task_id ? taskMap.get(a.task_id)?.title : null;
                  const oldLabel = formatActivityValue(a.old_value, a.field_name);
                  const newLabel = formatActivityValue(a.new_value, a.field_name);
                  return (
                    <div key={a.id} className="flex items-start gap-2.5 px-4 py-2.5">
                      <Avatar user={actor} size="xs" className="mt-0.5" />
                      <div className="min-w-0 flex-1 text-xs">
                        <p className="text-[var(--text-muted)] leading-relaxed">
                          <span className="font-medium text-[var(--text)]">
                            {actor?.full_name || "Teammate"}
                          </span>{" "}
                          {formatActionLabel(a.action)}
                          {taskTitle ? (
                            <>
                              {" "}
                              <span className="font-medium text-[var(--text)]">{taskTitle}</span>
                            </>
                          ) : null}
                          {newLabel && newLabel !== taskTitle ? (
                            <span className="text-[var(--text-subtle)]">
                              {" "}({oldLabel ? `${oldLabel} → ${newLabel}` : newLabel})
                            </span>
                          ) : null}
                        </p>
                        <p className="mt-0.5 text-[10px] text-[var(--text-subtle)]">
                          {new Date(a.created_at).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
