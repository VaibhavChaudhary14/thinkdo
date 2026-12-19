"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/workspace-provider";
import { Button, Input, Modal, Select, Textarea } from "@/components/ui/primitives";
import { Avatar } from "@/components/ui/avatar";
import { cn, TASK_PRIORITY_ORDER, TASK_PRIORITY_META, TASK_STATUS_ORDER, TASK_STATUS_META } from "@/lib/utils";
import type { TaskPriority, TaskStatus } from "@/types/database";

export function QuickAddTaskModal() {
  const supabase = React.useMemo(() => createClient(), []);
  const {
    profile,
    members,
    projects,
    quickAddOpen,
    quickAddDefaults,
    setQuickAddOpen,
    triggerRefresh,
  } = useWorkspace();

  const [projectId, setProjectId] = React.useState("");
  const [parentTaskId, setParentTaskId] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [priority, setPriority] = React.useState<TaskPriority>("medium");
  const [status, setStatus] = React.useState<TaskStatus>("to_do");
  const [dueDate, setDueDate] = React.useState("");
  const [assigneeIds, setAssigneeIds] = React.useState<string[]>([]);
  const [parentTasks, setParentTasks] = React.useState<Array<{ id: string; title: string }>>([]);
  const [saving, setSaving] = React.useState(false);

  const activeProjects = React.useMemo(
    () => projects.filter((p) => p.status !== "archived"),
    [projects]
  );

  React.useEffect(() => {
    if (!quickAddOpen) return;
    setProjectId(quickAddDefaults.projectId || activeProjects[0]?.id || "");
    setParentTaskId(quickAddDefaults.parentTaskId || "");
    setDueDate(quickAddDefaults.dueDate || "");
    setTitle("");
    setDescription("");
    setPriority("medium");
    setStatus("to_do");
    setAssigneeIds([]);
  }, [quickAddOpen, quickAddDefaults, activeProjects]);

  React.useEffect(() => {
    if (!quickAddOpen || !projectId) {
      setParentTasks([]);
      return;
    }
    supabase
      .from("tasks")
      .select("id, title")
      .eq("project_id", projectId)
      .is("parent_task_id", null)
      .order("position")
      .then(({ data }) => {
        setParentTasks(data ?? []);
      });
  }, [supabase, quickAddOpen, projectId]);

  const toggleAssignee = (id: string) => {
    setAssigneeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Please enter a task title.");
      return;
    }
    if (!projectId) {
      toast.error("Please create or select a project first.");
      return;
    }

    setSaving(true);
    try {
      const { data: task, error } = await supabase
        .from("tasks")
        .insert({
          team_id: profile.team_id,
          project_id: projectId,
          parent_task_id: parentTaskId || null,
          title: title.trim(),
          description: description.trim(),
          created_by: profile.id,
          due_date: dueDate || null,
          priority,
          status,
        })
        .select("id, title")
        .single();

      if (error || !task) {
        toast.error(error?.message || "Could not create task.");
        return;
      }

      if (assigneeIds.length > 0) {
        await supabase.from("task_assignees").insert(
          assigneeIds.map((uid) => ({
            team_id: profile.team_id,
            task_id: task.id,
            user_id: uid,
            assigned_by: profile.id,
          }))
        );
      }

      const assigneeNames = members
        .filter((m) => assigneeIds.includes(m.id))
        .map((m) => m.full_name)
        .join(", ");

      await supabase.from("activity_logs").insert({
        team_id: profile.team_id,
        project_id: projectId,
        task_id: task.id,
        actor_id: profile.id,
        action: "created_task",
        entity_type: "task",
        entity_id: task.id,
        new_value: assigneeNames ? `${task.title} (${assigneeNames})` : task.title,
      });

      // Trigger in-app + Telegram alerts asynchronously (never blocks creation)
      if (assigneeIds.length > 0) {
        void fetch("/api/telegram/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "task_event",
            taskId: task.id,
            recipientIds: assigneeIds,
            eventType: priority === "urgent" ? "urgent_task" : "task_assigned",
          }),
        }).catch(() => {});
      }

      toast.success(
        parentTaskId ? "Subtask added." : "Task added and synced with your team."
      );
      setQuickAddOpen(false);
      triggerRefresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={quickAddOpen}
      onClose={() => setQuickAddOpen(false)}
      title={quickAddDefaults.parentTaskId ? "Add Subtask" : "Quick Add Task"}
      description="Create a task or subtask and notify assigned teammates."
      maxWidth="max-w-xl"
    >
      {activeProjects.length === 0 ? (
        <div className="py-6 text-center space-y-3">
          <p className="text-sm font-medium text-[var(--text)]">
            Create a project first
          </p>
          <p className="text-xs text-[var(--text-subtle)]">
            Every task belongs to a project workspace.
          </p>
          <Link href="/projects" onClick={() => setQuickAddOpen(false)} className="inline-block">
            <Button size="sm">Go to Projects</Button>
          </Link>
        </div>
      ) : (
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Project
            </label>
            <Select
              value={projectId}
              onChange={(e) => {
                setProjectId(e.target.value);
                setParentTaskId("");
              }}
              required
            >
              <option value="" disabled>
                Select project
              </option>
              {activeProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Parent Major Task (Optional)
            </label>
            <Select
              value={parentTaskId}
              onChange={(e) => setParentTaskId(e.target.value)}
            >
              <option value="">None (Major Task)</option>
              {parentTasks.map((pt) => (
                <option key={pt.id} value={pt.id}>
                  {pt.title}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
            Task Title
          </label>
          <Input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Design homepage hero section"
            required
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
            placeholder="Optional context, links, or acceptance criteria..."
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
              Status
            </label>
            <Select
              value={status}
              onChange={(e) => setStatus(e.target.value as TaskStatus)}
            >
              {TASK_STATUS_ORDER.map((st) => (
                <option key={st} value={st}>
                  {TASK_STATUS_META[st].label}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Deadline
            </label>
            <Input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">
            Assign Team Members ({assigneeIds.length} selected)
          </label>
          <div className="flex flex-wrap gap-1.5">
            {members
              .filter((m) => m.is_active)
              .map((m) => {
                const selected = assigneeIds.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleAssignee(m.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs font-medium transition-colors cursor-pointer",
                      selected
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"
                    )}
                  >
                    <Avatar user={m} size="xs" />
                    <span>{m.full_name.split(" ")[0]}</span>
                  </button>
                );
              })}
          </div>
          {assigneeIds.length > 0 ? (
            <p className="mt-1.5 text-[11px] text-[var(--text-subtle)]">
              Assigned members receive an in-app alert and an instant Telegram message once their account is linked.
            </p>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
          <Button
            type="button"
            variant="ghost"
            onClick={() => setQuickAddOpen(false)}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Creating..." : "Create Task"}
          </Button>
        </div>
      </form>
      )}
    </Modal>
  );
}
