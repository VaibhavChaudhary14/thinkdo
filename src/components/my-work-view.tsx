"use client";

import * as React from "react";
import { addDays, format, startOfDay } from "date-fns";
import { CalendarDays, Check, List, Plus, Users } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/workspace-provider";
import { AvatarStack } from "@/components/ui/avatar";
import { Badge, Button, Card, Input, Select } from "@/components/ui/primitives";
import {
  cn,
  formatShortDate,
  isDateDueToday,
  isDateDueTomorrow,
  isDateInNextDays,
  isDateOverdue,
  TASK_PRIORITY_META,
  TASK_PRIORITY_ORDER,
  TASK_STATUS_META,
  TASK_STATUS_ORDER,
} from "@/lib/utils";
import type { Task, TaskStatus } from "@/types/database";

type BucketKey = "today" | "tomorrow" | "week" | "upcoming" | "overdue" | "completed";

const BUCKETS: Array<{ key: BucketKey; label: string }> = [
  { key: "today", label: "Today" },
  { key: "tomorrow", label: "Tomorrow" },
  { key: "week", label: "This Week" },
  { key: "upcoming", label: "Upcoming" },
  { key: "overdue", label: "Overdue" },
  { key: "completed", label: "Completed" },
];

export function MyWorkView() {
  const supabase = React.useMemo(() => createClient(), []);
  const { profile, members, projects, dataVersion, triggerRefresh, openTask, openQuickAdd } =
    useWorkspace();

  const [scope, setScope] = React.useState<"mine" | "team">("mine");
  const [viewMode, setViewMode] = React.useState<"list" | "planner">("list");
  const [bucket, setBucket] = React.useState<BucketKey>("today");
  const [filterProject, setFilterProject] = React.useState("all");
  const [filterMember, setFilterMember] = React.useState("all");
  const [filterPriority, setFilterPriority] = React.useState("all");
  const [filterStatus, setFilterStatus] = React.useState("all");

  const [tasks, setTasks] = React.useState<Task[]>([]);
  const [assignees, setAssignees] = React.useState<Array<{ task_id: string; user_id: string }>>([]);

  const memberMap = React.useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const projectMap = React.useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  React.useEffect(() => {
    Promise.all([
      supabase
        .from("tasks")
        .select("*")
        .eq("team_id", profile.team_id)
        .order("due_date", { ascending: true, nullsFirst: false }),
      supabase.from("task_assignees").select("task_id, user_id").eq("team_id", profile.team_id),
    ]).then(([tRes, aRes]) => {
      setTasks((tRes.data ?? []) as Task[]);
      setAssignees((aRes.data ?? []) as Array<{ task_id: string; user_id: string }>);
    });
  }, [supabase, profile.team_id, dataVersion]);

  const assigneeMap = React.useMemo(() => {
    const map = new Map<string, string[]>();
    for (const row of assignees) {
      const list = map.get(row.task_id) ?? [];
      list.push(row.user_id);
      map.set(row.task_id, list);
    }
    return map;
  }, [assignees]);

  const baseTasks = React.useMemo(() => {
    return tasks.filter((t) => {
      const ids = assigneeMap.get(t.id) ?? [];
      if (scope === "mine" && !ids.includes(profile.id)) return false;
      if (scope === "team" && filterMember !== "all" && !ids.includes(filterMember)) return false;
      if (filterProject !== "all" && t.project_id !== filterProject) return false;
      if (filterPriority !== "all" && t.priority !== filterPriority) return false;
      if (filterStatus !== "all" && t.status !== filterStatus) return false;
      return true;
    });
  }, [tasks, assigneeMap, scope, profile.id, filterMember, filterProject, filterPriority, filterStatus]);

  const inBucket = (t: Task, key: BucketKey) => {
    switch (key) {
      case "today":
        return t.status !== "completed" && isDateDueToday(t.due_date);
      case "tomorrow":
        return t.status !== "completed" && isDateDueTomorrow(t.due_date);
      case "week":
        return t.status !== "completed" && isDateInNextDays(t.due_date, 7);
      case "upcoming":
        return (
          t.status !== "completed" &&
          Boolean(t.due_date) &&
          !isDateOverdue(t.due_date, t.status) &&
          !isDateDueToday(t.due_date)
        );
      case "overdue":
        return isDateOverdue(t.due_date, t.status);
      case "completed":
        return t.status === "completed";
    }
  };

  const bucketTasks = baseTasks.filter((t) => inBucket(t, bucket));

  const handleToggleComplete = async (t: Task) => {
    const next: TaskStatus = t.status === "completed" ? "to_do" : "completed";
    const { error } = await supabase.from("tasks").update({ status: next }).eq("id", t.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    triggerRefresh();
  };

  const handleMoveDate = async (taskId: string, newDate: string) => {
    const { error } = await supabase
      .from("tasks")
      .update({ due_date: newDate || null })
      .eq("id", taskId);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Deadline updated.");
    triggerRefresh();
  };

  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(startOfDay(new Date()), i));

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--text)]">
            {scope === "mine" ? "My Work" : "Team Work Planner"}
          </h1>
          <p className="text-sm text-[var(--text-subtle)]">
            See what needs attention today, what is coming next, and what is overdue.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5">
            <button
              onClick={() => setScope("mine")}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer",
                scope === "mine"
                  ? "bg-[var(--accent)] text-white"
                  : "text-[var(--text-muted)]"
              )}
            >
              My Tasks
            </button>
            <button
              onClick={() => setScope("team")}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer",
                scope === "team"
                  ? "bg-[var(--accent)] text-white"
                  : "text-[var(--text-muted)]"
              )}
            >
              <Users className="h-3 w-3" />
              Team-wide
            </button>
          </div>

          <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5">
            <button
              onClick={() => setViewMode("list")}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer",
                viewMode === "list" ? "bg-[var(--surface-muted)] text-[var(--text)]" : "text-[var(--text-subtle)]"
              )}
            >
              <List className="h-3.5 w-3.5" />
              List
            </button>
            <button
              onClick={() => setViewMode("planner")}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer",
                viewMode === "planner" ? "bg-[var(--surface-muted)] text-[var(--text)]" : "text-[var(--text-subtle)]"
              )}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Weekly
            </button>
          </div>

          <Button size="sm" onClick={() => openQuickAdd()}>
            <Plus className="h-4 w-4" />
            Add Task
          </Button>
        </div>
      </div>

      {/* Filters bar */}
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={filterProject}
          onChange={(e) => setFilterProject(e.target.value)}
          className="w-44 h-8 text-xs"
        >
          <option value="all">All Projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        {scope === "team" ? (
          <Select
            value={filterMember}
            onChange={(e) => setFilterMember(e.target.value)}
            className="w-40 h-8 text-xs"
          >
            <option value="all">All Members</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.full_name}
              </option>
            ))}
          </Select>
        ) : null}
        <Select
          value={filterPriority}
          onChange={(e) => setFilterPriority(e.target.value)}
          className="w-36 h-8 text-xs"
        >
          <option value="all">All Priorities</option>
          {TASK_PRIORITY_ORDER.map((p) => (
            <option key={p} value={p}>
              {TASK_PRIORITY_META[p].label}
            </option>
          ))}
        </Select>
        <Select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="w-36 h-8 text-xs"
        >
          <option value="all">All Statuses</option>
          {TASK_STATUS_ORDER.map((s) => (
            <option key={s} value={s}>
              {TASK_STATUS_META[s].label}
            </option>
          ))}
        </Select>
      </div>

      {viewMode === "list" ? (
        <>
          <div className="flex items-center gap-1 overflow-x-auto pb-1">
            {BUCKETS.map((b) => {
              const count = baseTasks.filter((t) => inBucket(t, b.key)).length;
              return (
                <button
                  key={b.key}
                  onClick={() => setBucket(b.key)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer",
                    bucket === b.key
                      ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
                      : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"
                  )}
                >
                  <span>{b.label}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] tabular-nums",
                      b.key === "overdue" && count > 0
                        ? "bg-red-500 text-white"
                        : "bg-[var(--surface-muted)] text-[var(--text-subtle)]"
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <Card className="overflow-hidden divide-y divide-[var(--border)]">
            {bucketTasks.length === 0 ? (
              <div className="py-12 text-center text-xs text-[var(--text-subtle)]">
                No tasks in &ldquo;{BUCKETS.find((b) => b.key === bucket)?.label}&rdquo;.
              </div>
            ) : (
              bucketTasks.map((t) => {
                const proj = projectMap.get(t.project_id);
                const tAssignees = (assigneeMap.get(t.id) ?? [])
                  .map((id) => memberMap.get(id))
                  .filter((u): u is NonNullable<typeof u> => Boolean(u));
                return (
                  <div
                    key={t.id}
                    className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    <button
                      onClick={() => void handleToggleComplete(t)}
                      className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded border cursor-pointer",
                        t.status === "completed"
                          ? "border-emerald-600 bg-emerald-600 text-white"
                          : "border-[var(--border-strong)]"
                      )}
                      aria-label="Toggle complete"
                    >
                      {t.status === "completed" ? <Check className="h-3 w-3" /> : null}
                    </button>

                    <button
                      onClick={() => openTask(t.id)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div
                        className={cn(
                          "text-sm font-medium truncate",
                          t.status === "completed"
                            ? "line-through text-[var(--text-subtle)]"
                            : "text-[var(--text)]"
                        )}
                      >
                        {t.title}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--text-subtle)]">
                        <span
                          className="inline-block h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: proj?.color || "#2563eb" }}
                        />
                        <span>{proj?.name || "Project"}</span>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 ml-auto">
                      <AvatarStack users={tAssignees} max={2} />
                      <Badge className={TASK_PRIORITY_META[t.priority].badgeClass}>
                        {TASK_PRIORITY_META[t.priority].label}
                      </Badge>
                      <Badge className={TASK_STATUS_META[t.status].badgeClass}>
                        {TASK_STATUS_META[t.status].label}
                      </Badge>
                      <Input
                        type="date"
                        value={t.due_date || ""}
                        onChange={(e) => void handleMoveDate(t.id, e.target.value)}
                        title="Reschedule deadline"
                        className="h-7 w-34 text-[11px] tabular-nums"
                      />
                    </div>
                  </div>
                );
              })
            )}
          </Card>
        </>
      ) : (
        /* Weekly Planner Grid */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3">
          {weekDays.map((day, idx) => {
            const iso = format(day, "yyyy-MM-dd");
            const dayTasks = baseTasks.filter((t) => t.due_date === iso);
            return (
              <Card key={iso} className="flex flex-col min-h-[260px] overflow-hidden">
                <div
                  className={cn(
                    "px-3 py-2.5 border-b border-[var(--border)] flex items-center justify-between",
                    idx === 0 ? "bg-[var(--accent-soft)]" : "bg-[var(--surface-muted)]/40"
                  )}
                >
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-subtle)]">
                      {idx === 0 ? "Today" : format(day, "EEE")}
                    </div>
                    <div className="text-sm font-semibold text-[var(--text)] tabular-nums">
                      {format(day, "d MMM")}
                    </div>
                  </div>
                  <button
                    onClick={() => openQuickAdd({ dueDate: iso })}
                    className="rounded p-1 text-[var(--text-subtle)] hover:bg-[var(--surface)] cursor-pointer"
                    title={`Add task due ${format(day, "d MMM")}`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="p-2 space-y-2 flex-1">
                  {dayTasks.length === 0 ? (
                    <p className="py-4 text-center text-[11px] text-[var(--text-subtle)]">
                      Clear
                    </p>
                  ) : (
                    dayTasks.map((t) => (
                      <button
                        key={t.id}
                        onClick={() => openTask(t.id)}
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 text-left hover:border-[var(--border-strong)] cursor-pointer space-y-1"
                      >
                        <div className="flex items-start gap-1.5">
                          <span
                            className={cn(
                              "mt-1 h-1.5 w-1.5 shrink-0 rounded-full",
                              TASK_PRIORITY_META[t.priority].dot
                            )}
                          />
                          <span
                            className={cn(
                              "text-xs font-medium leading-snug line-clamp-2",
                              t.status === "completed"
                                ? "line-through text-[var(--text-subtle)]"
                                : "text-[var(--text)]"
                            )}
                          >
                            {t.title}
                          </span>
                        </div>
                        <div className="text-[10px] text-[var(--text-subtle)] truncate">
                          {projectMap.get(t.project_id)?.name}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {viewMode === "planner" ? (
        <p className="text-xs text-[var(--text-subtle)]">
          Tip: Open any task card to change its deadline, assignee, or status. Current overdue tasks:{" "}
          <span className="font-semibold text-red-600 dark:text-red-400">
            {baseTasks.filter((t) => isDateOverdue(t.due_date, t.status)).length}
          </span>{" "}
          (switch to List → Overdue to reschedule in seconds).
        </p>
      ) : (
        <p className="text-[11px] text-[var(--text-subtle)]">
          Showing {bucketTasks.length} task{bucketTasks.length === 1 ? "" : "s"} · Today is{" "}
          {formatShortDate(new Date().toISOString().slice(0, 10)) === "Today"
            ? format(new Date(), "EEEE, d MMMM yyyy")
            : ""}
        </p>
      )}
    </div>
  );
}
