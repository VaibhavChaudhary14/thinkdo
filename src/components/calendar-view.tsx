"use client";

import * as React from "react";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  isToday,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/workspace-provider";
import { Button, Card, Select } from "@/components/ui/primitives";
import { cn, TASK_PRIORITY_META } from "@/lib/utils";
import type { Task } from "@/types/database";

export function CalendarView() {
  const supabase = React.useMemo(() => createClient(), []);
  const { profile, projects, members, dataVersion, openTask, openQuickAdd } =
    useWorkspace();

  const [month, setMonth] = React.useState(new Date());
  const [tasks, setTasks] = React.useState<Task[]>([]);
  const [assignees, setAssignees] = React.useState<Array<{ task_id: string; user_id: string }>>([]);
  const [projectFilter, setProjectFilter] = React.useState("all");
  const [memberFilter, setMemberFilter] = React.useState("all");

  const projectMap = React.useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  React.useEffect(() => {
    Promise.all([
      supabase.from("tasks").select("*").eq("team_id", profile.team_id),
      supabase.from("task_assignees").select("task_id, user_id").eq("team_id", profile.team_id),
    ]).then(([tRes, aRes]) => {
      setTasks((tRes.data ?? []) as Task[]);
      setAssignees((aRes.data ?? []) as Array<{ task_id: string; user_id: string }>);
    });
  }, [supabase, profile.team_id, dataVersion]);

  const assigneeMap = React.useMemo(() => {
    const map = new Map<string, string[]>();
    for (const r of assignees) {
      const list = map.get(r.task_id) ?? [];
      list.push(r.user_id);
      map.set(r.task_id, list);
    }
    return map;
  }, [assignees]);

  const visibleTasks = tasks.filter((t) => {
    if (!t.due_date) return false;
    if (projectFilter !== "all" && t.project_id !== projectFilter) return false;
    if (memberFilter !== "all" && !(assigneeMap.get(t.id) ?? []).includes(memberFilter)) return false;
    return true;
  });

  const gridStart = startOfWeek(startOfMonth(month), { weekStartsOn: 1 });
  const gridEnd = endOfWeek(endOfMonth(month), { weekStartsOn: 1 });
  const days = eachDayOfInterval({ start: gridStart, end: gridEnd });

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--text)]">
            Team Calendar
          </h1>
          <p className="text-sm text-[var(--text-subtle)]">
            Track project milestones and task deadlines across the month.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="w-40 h-8 text-xs"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Select
            value={memberFilter}
            onChange={(e) => setMemberFilter(e.target.value)}
            className="w-36 h-8 text-xs"
          >
            <option value="all">All Members</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.full_name}
              </option>
            ))}
          </Select>
          <div className="flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-1 py-0.5">
            <Button size="icon" variant="ghost" onClick={() => setMonth((m) => subMonths(m, 1))}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="min-w-28 text-center text-xs font-semibold text-[var(--text)]">
              {format(month, "MMMM yyyy")}
            </span>
            <Button size="icon" variant="ghost" onClick={() => setMonth((m) => addMonths(m, 1))}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <Button size="sm" variant="outline" onClick={() => setMonth(new Date())}>
            Today
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden">
        <div className="grid grid-cols-7 border-b border-[var(--border)] bg-[var(--surface-muted)]/60">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <div
              key={d}
              className="px-2 py-2 text-center text-[11px] font-semibold uppercase tracking-wide text-[var(--text-subtle)]"
            >
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 divide-x divide-y divide-[var(--border)]">
          {days.map((day) => {
            const iso = format(day, "yyyy-MM-dd");
            const dayTasks = visibleTasks.filter((t) => t.due_date === iso);
            const inMonth = isSameMonth(day, month);
            return (
              <div
                key={iso}
                className={cn(
                  "group min-h-[112px] p-1.5 flex flex-col gap-1",
                  inMonth ? "bg-[var(--surface)]" : "bg-[var(--bg)]/70"
                )}
              >
                <div className="flex items-center justify-between px-1">
                  <span
                    className={cn(
                      "inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium tabular-nums",
                      isToday(day)
                        ? "bg-[var(--accent)] text-white"
                        : inMonth
                        ? "text-[var(--text)]"
                        : "text-[var(--text-subtle)]/60"
                    )}
                  >
                    {format(day, "d")}
                  </span>
                  <button
                    onClick={() => openQuickAdd({ dueDate: iso })}
                    className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-[var(--text-subtle)] hover:bg-[var(--surface-hover)] cursor-pointer"
                    title="Add task on this date"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
                <div className="space-y-1 overflow-y-auto max-h-24">
                  {dayTasks.slice(0, 4).map((t) => {
                    const proj = projectMap.get(t.project_id);
                    return (
                      <button
                        key={t.id}
                        onClick={() => openTask(t.id)}
                        className="flex w-full items-center gap-1 rounded px-1.5 py-0.5 text-left text-[11px] hover:opacity-85 cursor-pointer"
                        style={{
                          backgroundColor: `${proj?.color || "#2563eb"}18`,
                          color: "var(--text)",
                        }}
                      >
                        <span
                          className={cn(
                            "h-1.5 w-1.5 shrink-0 rounded-full",
                            TASK_PRIORITY_META[t.priority].dot
                          )}
                        />
                        <span
                          className={cn(
                            "truncate",
                            t.status === "completed" ? "line-through opacity-60" : ""
                          )}
                        >
                          {t.title}
                        </span>
                      </button>
                    );
                  })}
                  {dayTasks.length > 4 ? (
                    <div className="px-1.5 text-[10px] text-[var(--text-subtle)]">
                      +{dayTasks.length - 4} more
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
