"use client";

import * as React from "react";
import Link from "next/link";
import { Plus, Search, Calendar, FolderKanban } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/workspace-provider";
import { Avatar } from "@/components/ui/avatar";
import {
  Badge,
  Button,
  Card,
  Input,
  Modal,
  ProgressBar,
  Select,
  Textarea,
} from "@/components/ui/primitives";
import {
  cn,
  formatShortDate,
  PROJECT_COLORS,
  PROJECT_STATUS_META,
  TASK_PRIORITY_META,
  TASK_PRIORITY_ORDER,
} from "@/lib/utils";
import type { ProjectStatus, TaskPriority } from "@/types/database";

const STATUS_TABS: Array<{ key: "all" | ProjectStatus; label: string }> = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "planning", label: "Planning" },
  { key: "not_started", label: "Not Started" },
  { key: "on_hold", label: "On Hold" },
  { key: "completed", label: "Completed" },
  { key: "archived", label: "Archived" },
];

export function ProjectsView() {
  const supabase = React.useMemo(() => createClient(), []);
  const { profile, settings, members, projects, dataVersion, triggerRefresh } =
    useWorkspace();

  const [statusFilter, setStatusFilter] = React.useState<"all" | ProjectStatus>("all");
  const [search, setSearch] = React.useState("");
  const [createOpen, setCreateOpen] = React.useState(false);
  const [taskCounts, setTaskCounts] = React.useState<
    Map<string, { total: number; done: number; overdue: number }>
  >(new Map());

  // Form state
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [objective, setObjective] = React.useState("");
  const [ownerId, setOwnerId] = React.useState(profile.id);
  const [startDate, setStartDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = React.useState("");
  const [priority, setPriority] = React.useState<TaskPriority>("medium");
  const [status, setStatus] = React.useState<ProjectStatus>("planning");
  const [color, setColor] = React.useState(PROJECT_COLORS[0]);
  const [saving, setSaving] = React.useState(false);

  const canCreate =
    profile.role === "admin" ||
    profile.role === "project_manager" ||
    settings.allow_member_project_creation;

  const memberMap = React.useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  React.useEffect(() => {
    supabase
      .from("project_progress_view")
      .select("project_id, total_tasks, completed_tasks, overdue_tasks")
      .then(({ data }) => {
        const map = new Map<string, { total: number; done: number; overdue: number }>();
        for (const r of data ?? []) {
          map.set(r.project_id, {
            total: r.total_tasks,
            done: r.completed_tasks,
            overdue: r.overdue_tasks,
          });
        }
        setTaskCounts(map);
      });
  }, [supabase, dataVersion]);

  const filtered = projects.filter((p) => {
    if (statusFilter === "all" && p.status === "archived") return false;
    if (statusFilter !== "all" && p.status !== statusFilter) return false;
    if (
      search.trim() &&
      !`${p.name} ${p.description} ${p.objective}`
        .toLowerCase()
        .includes(search.trim().toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const { data: proj, error } = await supabase
        .from("projects")
        .insert({
          team_id: profile.team_id,
          name: name.trim(),
          description: description.trim(),
          objective: objective.trim(),
          owner_id: ownerId || profile.id,
          start_date: startDate || null,
          due_date: dueDate || null,
          priority,
          status,
          color,
          created_by: profile.id,
        })
        .select("id, name")
        .single();

      if (error || !proj) {
        toast.error(error?.message || "Could not create project.");
        return;
      }

      await supabase.from("project_members").insert({
        team_id: profile.team_id,
        project_id: proj.id,
        user_id: ownerId || profile.id,
        responsibility: "Project Owner",
      });

      await supabase.from("activity_logs").insert({
        team_id: profile.team_id,
        project_id: proj.id,
        actor_id: profile.id,
        action: "created_project",
        entity_type: "project",
        entity_id: proj.id,
        new_value: proj.name,
      });

      toast.success(`Project "${proj.name}" created.`);
      setCreateOpen(false);
      setName("");
      setDescription("");
      setObjective("");
      setDueDate("");
      triggerRefresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--text)]">
            Projects
          </h1>
          <p className="text-sm text-[var(--text-subtle)]">
            Shared team workspaces organized by objectives, major tasks, and subtasks.
          </p>
        </div>
        {canCreate ? (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            New Project
          </Button>
        ) : null}
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.key}
              onClick={() => setStatusFilter(tab.key)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer",
                statusFilter === tab.key
                  ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
                  : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="relative w-full md:w-64">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]" />
          <Input
            placeholder="Filter projects..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 h-8 text-xs"
          />
        </div>
      </div>

      {/* Grid */}
      {filtered.length === 0 ? (
        <Card className="py-16 text-center">
          <FolderKanban className="mx-auto h-8 w-8 text-[var(--text-subtle)]" />
          <p className="mt-2 text-sm font-medium text-[var(--text)]">
            No matching projects
          </p>
          <p className="mt-1 text-xs text-[var(--text-subtle)]">
            Try changing the filter or create a new project workspace.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((proj) => {
            const stats = taskCounts.get(proj.id) ?? { total: 0, done: 0, overdue: 0 };
            const pct =
              stats.total > 0
                ? Math.round((stats.done / stats.total) * 100)
                : proj.status === "completed"
                ? 100
                : 0;
            const owner = proj.owner_id ? memberMap.get(proj.owner_id) : null;
            return (
              <Link key={proj.id} href={`/projects/${proj.id}`}>
                <Card className="h-full p-5 flex flex-col hover:border-[var(--border-strong)] transition-colors">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="h-3 w-3 shrink-0 rounded"
                        style={{ backgroundColor: proj.color }}
                      />
                      <h2 className="truncate text-base font-semibold text-[var(--text)]">
                        {proj.name}
                      </h2>
                    </div>
                    <Badge className={PROJECT_STATUS_META[proj.status].badgeClass}>
                      {PROJECT_STATUS_META[proj.status].label}
                    </Badge>
                  </div>

                  <p className="mt-2 line-clamp-2 text-xs text-[var(--text-subtle)] flex-1">
                    {proj.objective || proj.description || "No objective added yet."}
                  </p>

                  <div className="mt-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--text-subtle)] tabular-nums">
                        {stats.done}/{stats.total} tasks complete
                      </span>
                      <span className="font-semibold text-[var(--text)] tabular-nums">
                        {pct}%
                      </span>
                    </div>
                    <ProgressBar value={pct} color={proj.color} />
                  </div>

                  <div className="mt-4 pt-3 border-t border-[var(--border)] flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <Avatar user={owner} size="xs" />
                      <span className="truncate text-[var(--text-muted)]">
                        {owner?.full_name || "Unassigned"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {stats.overdue > 0 ? (
                        <Badge className="bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30">
                          {stats.overdue} overdue
                        </Badge>
                      ) : null}
                      <Badge className={TASK_PRIORITY_META[proj.priority].badgeClass}>
                        {TASK_PRIORITY_META[proj.priority].label}
                      </Badge>
                    </div>
                  </div>
                  {proj.due_date ? (
                    <div className="mt-2 flex items-center gap-1 text-[11px] text-[var(--text-subtle)] tabular-nums">
                      <Calendar className="h-3 w-3" />
                      Target: {formatShortDate(proj.due_date)}
                    </div>
                  ) : null}
                </Card>
              </Link>
            );
          })}
        </div>
      )}

      {/* Create Project Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create New Project"
        description="Set clear objectives, timelines, and an owner for the team."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Project Name
            </label>
            <Input
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Launch a New Website"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Project Objective
            </label>
            <Input
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              placeholder="What measurable outcome defines success?"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Description
            </label>
            <Textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Scope, key deliverables, or notes..."
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                Project Owner
              </label>
              <Select value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                {members
                  .filter((m) => m.is_active)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name}
                    </option>
                  ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                Status
              </label>
              <Select
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
              >
                {Object.entries(PROJECT_STATUS_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                Start Date
              </label>
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                Expected Completion
              </label>
              <Input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                Priority
              </label>
              <Select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
              >
                {TASK_PRIORITY_ORDER.map((pr) => (
                  <option key={pr} value={pr}>
                    {TASK_PRIORITY_META[pr].label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                Color Tag
              </label>
              <div className="flex items-center gap-2 pt-1.5">
                {PROJECT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={cn(
                      "h-6 w-6 rounded-full cursor-pointer transition-transform",
                      color === c ? "ring-2 ring-offset-2 ring-[var(--accent)] scale-110" : ""
                    )}
                    style={{ backgroundColor: c }}
                    aria-label={`Color ${c}`}
                  />
                ))}
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
            <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Creating..." : "Create Project"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
