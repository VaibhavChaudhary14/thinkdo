"use client";

import * as React from "react";
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckSquare,
  Copy,
  GitBranch,
  History,
  Link2,
  MessageSquare,
  Paperclip,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/workspace-provider";
import { Avatar } from "@/components/ui/avatar";
import {
  Badge,
  Button,
  Input,
  ProgressBar,
  Select,
  Textarea,
} from "@/components/ui/primitives";
import {
  cn,
  canTransitionTaskStatus,
  formatActionLabel,
  formatFileSize,
  formatShortDate,
  getAllowedNextStatuses,
  isDateOverdue,
  TASK_PRIORITY_META,
  TASK_PRIORITY_ORDER,
  TASK_STATUS_META,
  TASK_STATUS_ORDER,
} from "@/lib/utils";
import { FilePreviewModal } from "@/components/file-preview-modal";
import type {
  ActivityLog,
  Task,
  TaskAttachment,
  TaskChecklist,
  TaskComment,
  TaskPriority,
  TaskStatus,
} from "@/types/database";

export function TaskDetailDrawer() {
  const supabase = React.useMemo(() => createClient(), []);
  const {
    profile,
    members,
    projects,
    activeTaskId,
    closeTask,
    openTask,
    triggerRefresh,
    dataVersion,
  } = useWorkspace();

  const [loading, setLoading] = React.useState(false);
  const [task, setTask] = React.useState<Task | null>(null);
  const [conflict, setConflict] = React.useState(false);
  const [titleDraft, setTitleDraft] = React.useState("");
  const [descDraft, setDescDraft] = React.useState("");
  const [assigneeIds, setAssigneeIds] = React.useState<string[]>([]);
  const [subtasks, setSubtasks] = React.useState<Task[]>([]);
  const [checklists, setChecklists] = React.useState<TaskChecklist[]>([]);
  const [comments, setComments] = React.useState<TaskComment[]>([]);
  const [attachments, setAttachments] = React.useState<TaskAttachment[]>([]);
  const [activities, setActivities] = React.useState<ActivityLog[]>([]);
  const [deps, setDeps] = React.useState<Array<{ id: string; depends_on_task_id: string }>>([]);
  const [projectTasks, setProjectTasks] = React.useState<Array<{ id: string; title: string; status: TaskStatus }>>([]);

  const [newSubtask, setNewSubtask] = React.useState("");
  const [newChecklist, setNewChecklist] = React.useState("");
  const [newComment, setNewComment] = React.useState("");
  const [newDepId, setNewDepId] = React.useState("");
  const [uploading, setUploading] = React.useState(false);
  const [previewAttachment, setPreviewAttachment] = React.useState<TaskAttachment | null>(null);

  const memberMap = React.useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  const loadTask = React.useCallback(
    async (taskId: string, silent = false) => {
      if (!silent) setLoading(true);
      const { data: t } = await supabase
        .from("tasks")
        .select("*")
        .eq("id", taskId)
        .maybeSingle();

      if (!t) {
        setTask(null);
        setLoading(false);
        return;
      }

      const [
        assRes,
        subRes,
        chkRes,
        cmtRes,
        attRes,
        actRes,
        depRes,
        allProjTasksRes,
      ] = await Promise.all([
        supabase.from("task_assignees").select("user_id").eq("task_id", taskId),
        supabase
          .from("tasks")
          .select("*")
          .eq("parent_task_id", taskId)
          .order("position")
          .order("created_at"),
        supabase
          .from("task_checklists")
          .select("*")
          .eq("task_id", taskId)
          .order("position")
          .order("created_at"),
        supabase
          .from("task_comments")
          .select("*")
          .eq("task_id", taskId)
          .order("created_at", { ascending: true }),
        supabase
          .from("task_attachments")
          .select("*")
          .eq("task_id", taskId)
          .order("created_at", { ascending: false }),
        supabase
          .from("activity_logs")
          .select("*")
          .eq("task_id", taskId)
          .order("created_at", { ascending: false })
          .limit(25),
        supabase
          .from("task_dependencies")
          .select("id, depends_on_task_id")
          .eq("task_id", taskId),
        supabase
          .from("tasks")
          .select("id, title, status")
          .eq("project_id", t.project_id)
          .neq("id", taskId)
          .order("title"),
      ]);

      setTask(t as Task);
      if (!silent) {
        setTitleDraft(t.title);
        setDescDraft(t.description || "");
      }
      setAssigneeIds((assRes.data ?? []).map((a) => a.user_id as string));
      setSubtasks((subRes.data ?? []) as Task[]);
      setChecklists((chkRes.data ?? []) as TaskChecklist[]);
      setComments((cmtRes.data ?? []) as TaskComment[]);
      setAttachments((attRes.data ?? []) as TaskAttachment[]);
      setActivities((actRes.data ?? []) as ActivityLog[]);
      setDeps((depRes.data ?? []) as Array<{ id: string; depends_on_task_id: string }>);
      setProjectTasks((allProjTasksRes.data ?? []) as Array<{ id: string; title: string; status: TaskStatus }>);
      setConflict(false);
      setLoading(false);
    },
    [supabase]
  );

  React.useEffect(() => {
    if (!activeTaskId) {
      setTask(null);
      return;
    }
    void loadTask(activeTaskId, false);
  }, [activeTaskId, loadTask]);

  React.useEffect(() => {
    if (!activeTaskId || dataVersion === 0) return;
    void loadTask(activeTaskId, true);
  }, [activeTaskId, dataVersion, loadTask]);

  React.useEffect(() => {
    if (!activeTaskId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeTask();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeTaskId, closeTask]);

  if (!activeTaskId) return null;

  const updateTaskFields = async (
    updates: Partial<Pick<Task, "title" | "description" | "status" | "priority" | "start_date" | "due_date" | "project_id">>,
    audit?: { action: string; field: string; oldValue: string | null; newValue: string | null },
    whatsappEvent?: "deadline_changed" | "urgent_task"
  ) => {
    if (!task) return;
    const { data, error } = await supabase
      .from("tasks")
      .update(updates)
      .eq("id", task.id)
      .eq("version", task.version)
      .select("*")
      .maybeSingle();

    if (error) {
      toast.error(error.message);
      return;
    }

    if (!data) {
      setConflict(true);
      toast.error("Another teammate updated this task first. Click Refresh to load the latest version.");
      return;
    }

    setTask(data as Task);
    if (updates.title !== undefined) setTitleDraft(data.title);
    if (updates.description !== undefined) setDescDraft(data.description || "");

    if (audit) {
      await supabase.from("activity_logs").insert({
        team_id: profile.team_id,
        project_id: data.project_id,
        task_id: data.id,
        actor_id: profile.id,
        action: audit.action,
        entity_type: "task",
        entity_id: data.id,
        field_name: audit.field,
        old_value: audit.oldValue,
        new_value: audit.newValue,
      });
    }

    if (whatsappEvent && assigneeIds.length > 0) {
      void fetch("/api/telegram/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "task_event",
          taskId: data.id,
          recipientIds: assigneeIds,
          eventType: whatsappEvent,
        }),
      }).catch(() => {});
    }

    triggerRefresh();
  };

  const toggleAssignee = async (userId: string) => {
    if (!task) return;
    const isAssigned = assigneeIds.includes(userId);
    const targetName = memberMap.get(userId)?.full_name || "Member";

    if (isAssigned) {
      await supabase
        .from("task_assignees")
        .delete()
        .eq("task_id", task.id)
        .eq("user_id", userId);
      setAssigneeIds((prev) => prev.filter((id) => id !== userId));
      await supabase.from("activity_logs").insert({
        team_id: profile.team_id,
        project_id: task.project_id,
        task_id: task.id,
        actor_id: profile.id,
        action: "reassigned_task",
        entity_type: "task",
        entity_id: task.id,
        field_name: "assignee",
        old_value: targetName,
        new_value: "removed",
      });
    } else {
      await supabase.from("task_assignees").insert({
        team_id: profile.team_id,
        task_id: task.id,
        user_id: userId,
        assigned_by: profile.id,
      });
      setAssigneeIds((prev) => [...prev, userId]);
      await supabase.from("activity_logs").insert({
        team_id: profile.team_id,
        project_id: task.project_id,
        task_id: task.id,
        actor_id: profile.id,
        action: assigneeIds.length > 0 ? "reassigned_task" : "assigned_task",
        entity_type: "task",
        entity_id: task.id,
        field_name: "assignee",
        new_value: targetName,
      });

      void fetch("/api/telegram/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "task_event",
          taskId: task.id,
          recipientIds: [userId],
          eventType: assigneeIds.length > 0 ? "task_reassigned" : "task_assigned",
        }),
      }).catch(() => {});
      toast.success(`Assigned to ${targetName}`);
    }
    triggerRefresh();
  };

  const handleAddSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || !newSubtask.trim()) return;
    const { data, error } = await supabase
      .from("tasks")
      .insert({
        team_id: profile.team_id,
        project_id: task.project_id,
        parent_task_id: task.id,
        title: newSubtask.trim(),
        created_by: profile.id,
        priority: task.priority,
        status: "to_do",
        position: subtasks.length + 1,
      })
      .select("*")
      .single();

    if (error) {
      toast.error(error.message);
      return;
    }
    setSubtasks((prev) => [...prev, data as Task]);
    setNewSubtask("");
    triggerRefresh();
  };

  const toggleSubtaskStatus = async (sub: Task) => {
    const nextStatus: TaskStatus = sub.status === "completed" ? "to_do" : "completed";
    const check = canTransitionTaskStatus(sub.status, nextStatus, profile.role);
    if (!check.allowed) {
      toast.error(check.reason || "Status transition not allowed.");
      return;
    }
    const { data, error } = await supabase
      .from("tasks")
      .update({ status: nextStatus })
      .eq("id", sub.id)
      .select("*")
      .maybeSingle();
    if (error) {
      toast.error(error.message);
      return;
    }
    if (data) {
      setSubtasks((prev) => prev.map((s) => (s.id === sub.id ? (data as Task) : s)));
      triggerRefresh();
    }
  };

  const handleAddChecklist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || !newChecklist.trim()) return;
    const { data, error } = await supabase
      .from("task_checklists")
      .insert({
        team_id: profile.team_id,
        task_id: task.id,
        title: newChecklist.trim(),
        position: checklists.length + 1,
      })
      .select("*")
      .single();
    if (error) {
      toast.error(error.message);
      return;
    }
    setChecklists((prev) => [...prev, data as TaskChecklist]);
    setNewChecklist("");
    triggerRefresh();
  };

  const toggleChecklist = async (item: TaskChecklist) => {
    const next = !item.is_completed;
    const { data } = await supabase
      .from("task_checklists")
      .update({
        is_completed: next,
        completed_by: next ? profile.id : null,
        completed_at: next ? new Date().toISOString() : null,
      })
      .eq("id", item.id)
      .select("*")
      .maybeSingle();
    if (data) {
      setChecklists((prev) => prev.map((c) => (c.id === item.id ? (data as TaskChecklist) : c)));
    }
  };

  const deleteChecklist = async (id: string) => {
    await supabase.from("task_checklists").delete().eq("id", id);
    setChecklists((prev) => prev.filter((c) => c.id !== id));
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || !newComment.trim()) return;
    const { data, error } = await supabase
      .from("task_comments")
      .insert({
        team_id: profile.team_id,
        task_id: task.id,
        author_id: profile.id,
        body: newComment.trim(),
      })
      .select("*")
      .single();
    if (error) {
      toast.error(error.message);
      return;
    }
    setComments((prev) => [...prev, data as TaskComment]);
    setNewComment("");
    await supabase.from("activity_logs").insert({
      team_id: profile.team_id,
      project_id: task.project_id,
      task_id: task.id,
      actor_id: profile.id,
      action: "added_comment",
      entity_type: "comment",
      entity_id: data.id,
      new_value: newComment.trim().slice(0, 80),
    });
    triggerRefresh();
  };

  const handleDeleteComment = async (id: string) => {
    await supabase.from("task_comments").delete().eq("id", id);
    setComments((prev) => prev.filter((c) => c.id !== id));
  };

  const handleAddDependency = async () => {
    if (!task || !newDepId) return;
    const { data, error } = await supabase
      .from("task_dependencies")
      .insert({
        team_id: profile.team_id,
        task_id: task.id,
        depends_on_task_id: newDepId,
        created_by: profile.id,
      })
      .select("id, depends_on_task_id")
      .single();
    if (error) {
      toast.error(error.message);
      return;
    }
    setDeps((prev) => [...prev, data]);
    setNewDepId("");
    toast.success("Dependency added.");
  };

  const handleRemoveDependency = async (depId: string) => {
    await supabase.from("task_dependencies").delete().eq("id", depId);
    setDeps((prev) => prev.filter((d) => d.id !== depId));
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0 || !task) return;
    setUploading(true);
    try {
      const uploaded: TaskAttachment[] = [];
      for (const file of files) {
        const form = new FormData();
        form.append("file", file);
        form.append("project_id", task.project_id);
        form.append("task_id", task.id);
        const res = await fetch("/api/attachments/upload", { method: "POST", body: form });
        const data = await res.json();
        if (!res.ok) {
          toast.error(`${file.name}: ${data.error || "Upload failed"}`);
          continue;
        }
        uploaded.push(data.attachment as TaskAttachment);
      }
      if (uploaded.length > 0) {
        setAttachments((prev) => [...uploaded.reverse(), ...prev]);
        toast.success(
          uploaded.length === 1 ? "Attachment uploaded." : `${uploaded.length} attachments uploaded.`
        );
      }
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleDuplicate = async () => {
    if (!task) return;
    const { data, error } = await supabase
      .from("tasks")
      .insert({
        team_id: profile.team_id,
        project_id: task.project_id,
        parent_task_id: task.parent_task_id,
        title: `${task.title} (Copy)`,
        description: task.description,
        created_by: profile.id,
        start_date: task.start_date,
        due_date: task.due_date,
        priority: task.priority,
        status: "to_do",
      })
      .select("id")
      .single();
    if (error || !data) {
      toast.error(error?.message || "Failed to duplicate task");
      return;
    }
    toast.success("Task duplicated.");
    triggerRefresh();
    openTask(data.id);
  };

  const handleDelete = async () => {
    if (!task) return;
    const ok = window.confirm(`Delete "${task.title}" and its subtasks?`);
    if (!ok) return;
    const { error } = await supabase.from("tasks").delete().eq("id", task.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Task deleted.");
    triggerRefresh();
    closeTask();
  };

  const completedSubtasks = subtasks.filter((s) => s.status === "completed").length;
  const subtaskProgress =
    subtasks.length > 0 ? Math.round((completedSubtasks / subtasks.length) * 100) : 0;
  const completedChecks = checklists.filter((c) => c.is_completed).length;
  const openDeps = deps.filter((d) => {
    const target = projectTasks.find((pt) => pt.id === d.depends_on_task_id);
    return target && target.status !== "completed";
  });

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-[1px]"
        onClick={closeTask}
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative z-10 flex h-full w-full max-w-2xl flex-col bg-[var(--surface)] border-l border-[var(--border)] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {task ? (
              <Badge className={TASK_STATUS_META[task.status].badgeClass}>
                {TASK_STATUS_META[task.status].label}
              </Badge>
            ) : null}
            {task && isDateOverdue(task.due_date, task.status) ? (
              <Badge className="bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30">
                Overdue
              </Badge>
            ) : null}
            {task?.parent_task_id ? (
              <span className="text-[11px] text-[var(--text-subtle)]">Subtask</span>
            ) : (
              <span className="text-[11px] text-[var(--text-subtle)]">Major Task</span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {task ? (
              <>
                <Button
                  size="icon"
                  variant="ghost"
                  title="Duplicate task"
                  onClick={handleDuplicate}
                >
                  <Copy className="h-4 w-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  title="Delete task"
                  onClick={handleDelete}
                  className="hover:text-red-500"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </>
            ) : null}
            <Button size="icon" variant="ghost" onClick={closeTask} aria-label="Close">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          {loading || !task ? (
            <div className="py-12 text-center text-sm text-[var(--text-subtle)]">
              {loading ? "Loading task details..." : "Task not found."}
            </div>
          ) : (
            <>
              {conflict ? (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>This task was edited by a teammate. Refresh to avoid overwriting their changes.</span>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void loadTask(task.id, false)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Refresh
                  </Button>
                </div>
              ) : null}

              {openDeps.length > 0 ? (
                <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                  <GitBranch className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Waiting on {openDeps.length} incomplete prerequisite task{openDeps.length > 1 ? "s" : ""} before starting.
                  </span>
                </div>
              ) : null}

              {/* Title & Description */}
              <div className="space-y-3">
                <input
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={() => {
                    if (titleDraft.trim() && titleDraft.trim() !== task.title) {
                      void updateTaskFields(
                        { title: titleDraft.trim() },
                        {
                          action: "updated_task",
                          field: "title",
                          oldValue: task.title,
                          newValue: titleDraft.trim(),
                        }
                      );
                    }
                  }}
                  className="w-full bg-transparent text-lg font-semibold text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30 rounded px-1 -mx-1"
                />
                <Textarea
                  rows={3}
                  value={descDraft}
                  onChange={(e) => setDescDraft(e.target.value)}
                  onBlur={() => {
                    if (descDraft !== (task.description || "")) {
                      void updateTaskFields(
                        { description: descDraft },
                        {
                          action: "updated_task",
                          field: "description",
                          oldValue: task.description || "",
                          newValue: descDraft,
                        }
                      );
                    }
                  }}
                  placeholder="Add description, notes, or references..."
                />
              </div>

              {/* Metadata grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[var(--text-subtle)]">
                    Status
                  </label>
                  <Select
                    value={task.status}
                    disabled={
                      task.status === "completed" &&
                      profile.role === "team_member"
                    }
                    onChange={(e) => {
                      const next = e.target.value as TaskStatus;
                      const check = canTransitionTaskStatus(task.status, next, profile.role);
                      if (!check.allowed) {
                        toast.error(check.reason || "Status transition not allowed.");
                        return;
                      }
                      const auditAction =
                        task.status === "completed" && next !== "completed"
                          ? "reopened_task"
                          : next === "completed"
                          ? "completed_task"
                          : "updated_status";
                      void updateTaskFields(
                        { status: next },
                        {
                          action: auditAction,
                          field: "status",
                          oldValue: task.status,
                          newValue: next,
                        }
                      );
                    }}
                  >
                    {TASK_STATUS_ORDER.map((st) => {
                      const allowed = getAllowedNextStatuses(task.status, profile.role).includes(st);
                      return (
                        <option key={st} value={st} disabled={!allowed}>
                          {TASK_STATUS_META[st].label}
                          {!allowed ? " (locked)" : ""}
                        </option>
                      );
                    })}
                  </Select>
                  {task.status === "completed" && profile.role === "team_member" ? (
                    <p className="mt-1 text-[10px] text-[var(--text-subtle)]">
                      Completed tasks can only be reopened by an Admin or Project Manager.
                    </p>
                  ) : null}
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[var(--text-subtle)]">
                    Priority
                  </label>
                  <Select
                    value={task.priority}
                    onChange={(e) => {
                      const next = e.target.value as TaskPriority;
                      void updateTaskFields(
                        { priority: next },
                        {
                          action: "updated_task",
                          field: "priority",
                          oldValue: task.priority,
                          newValue: next,
                        },
                        next === "urgent" ? "urgent_task" : undefined
                      );
                    }}
                  >
                    {TASK_PRIORITY_ORDER.map((pr) => (
                      <option key={pr} value={pr}>
                        {TASK_PRIORITY_META[pr].label}
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[var(--text-subtle)]">
                    Start Date
                  </label>
                  <Input
                    type="date"
                    value={task.start_date || ""}
                    onChange={(e) =>
                      void updateTaskFields({ start_date: e.target.value || null })
                    }
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[var(--text-subtle)]">
                    Deadline
                  </label>
                  <Input
                    type="date"
                    value={task.due_date || ""}
                    onChange={(e) => {
                      const next = e.target.value || null;
                      void updateTaskFields(
                        { due_date: next },
                        {
                          action: "changed_deadline",
                          field: "due_date",
                          oldValue: task.due_date,
                          newValue: next,
                        },
                        "deadline_changed"
                      );
                    }}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-[var(--text-subtle)]">
                    Project
                  </label>
                  <Select
                    value={task.project_id}
                    onChange={(e) => {
                      const nextProj = e.target.value;
                      void updateTaskFields(
                        { project_id: nextProj },
                        {
                          action: "updated_task",
                          field: "project",
                          oldValue: task.project_id,
                          newValue: nextProj,
                        }
                      );
                    }}
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {/* Assignees */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                  Assigned Members
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {members
                    .filter((m) => m.is_active)
                    .map((m) => {
                      const selected = assigneeIds.includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => void toggleAssignee(m.id)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                            selected
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                              : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"
                          )}
                        >
                          <Avatar user={m} size="xs" />
                          <span>{m.full_name}</span>
                        </button>
                      );
                    })}
                </div>
              </div>

              {/* Subtasks (shown on major tasks) */}
              {!task.parent_task_id ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                      Subtasks ({completedSubtasks}/{subtasks.length})
                    </h3>
                    {subtasks.length > 0 ? (
                      <span className="text-xs font-semibold text-[var(--text-muted)] tabular-nums">
                        {subtaskProgress}%
                      </span>
                    ) : null}
                  </div>
                  {subtasks.length > 0 ? <ProgressBar value={subtaskProgress} /> : null}
                  <div className="space-y-1.5">
                    {subtasks.map((sub) => (
                      <div
                        key={sub.id}
                        className="flex items-center gap-2.5 rounded-lg border border-[var(--border)] px-3 py-2 hover:bg-[var(--surface-hover)]"
                      >
                        <button
                          onClick={() => void toggleSubtaskStatus(sub)}
                          className={cn(
                            "flex h-4 w-4 shrink-0 items-center justify-center rounded border cursor-pointer",
                            sub.status === "completed"
                              ? "border-emerald-600 bg-emerald-600 text-white"
                              : "border-[var(--border-strong)]"
                          )}
                          aria-label="Toggle subtask complete"
                        >
                          {sub.status === "completed" ? <Check className="h-3 w-3" /> : null}
                        </button>
                        <button
                          onClick={() => openTask(sub.id)}
                          className={cn(
                            "flex-1 text-left text-sm cursor-pointer",
                            sub.status === "completed"
                              ? "line-through text-[var(--text-subtle)]"
                              : "text-[var(--text)]"
                          )}
                        >
                          {sub.title}
                        </button>
                        {sub.due_date ? (
                          <span className="text-[11px] text-[var(--text-subtle)] tabular-nums">
                            {formatShortDate(sub.due_date)}
                          </span>
                        ) : null}
                      </div>
                    ))}
                  </div>
                  <form onSubmit={handleAddSubtask} className="flex gap-2">
                    <Input
                      value={newSubtask}
                      onChange={(e) => setNewSubtask(e.target.value)}
                      placeholder="Add a subtask..."
                    />
                    <Button type="submit" size="sm" variant="secondary">
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </Button>
                  </form>
                </div>
              ) : null}

              {/* Checklists */}
              <div className="space-y-2.5">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                  <CheckSquare className="h-3.5 w-3.5" />
                  Checklist ({completedChecks}/{checklists.length})
                </h3>
                <div className="space-y-1">
                  {checklists.map((item) => (
                    <div
                      key={item.id}
                      className="group flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-[var(--surface-hover)]"
                    >
                      <button
                        onClick={() => void toggleChecklist(item)}
                        className={cn(
                          "flex h-4 w-4 shrink-0 items-center justify-center rounded border cursor-pointer",
                          item.is_completed
                            ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                            : "border-[var(--border-strong)]"
                        )}
                      >
                        {item.is_completed ? <Check className="h-3 w-3" /> : null}
                      </button>
                      <span
                        className={cn(
                          "flex-1 text-sm",
                          item.is_completed
                            ? "line-through text-[var(--text-subtle)]"
                            : "text-[var(--text)]"
                        )}
                      >
                        {item.title}
                      </span>
                      <button
                        onClick={() => void deleteChecklist(item.id)}
                        className="opacity-0 group-hover:opacity-100 text-[var(--text-subtle)] hover:text-red-500 cursor-pointer"
                        aria-label="Delete checklist item"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleAddChecklist} className="flex gap-2">
                  <Input
                    value={newChecklist}
                    onChange={(e) => setNewChecklist(e.target.value)}
                    placeholder="Add checklist item..."
                  />
                  <Button type="submit" size="sm" variant="secondary">
                    Add
                  </Button>
                </form>
              </div>

              {/* Dependencies */}
              <div className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                  <Link2 className="h-3.5 w-3.5" />
                  Dependencies (Blocked By)
                </h3>
                {deps.map((d) => {
                  const target = projectTasks.find((pt) => pt.id === d.depends_on_task_id);
                  return (
                    <div
                      key={d.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs"
                    >
                      <button
                        onClick={() => openTask(d.depends_on_task_id)}
                        className="truncate text-[var(--text)] hover:text-[var(--accent)] cursor-pointer"
                      >
                        {target?.title || "Task"}
                      </button>
                      <div className="flex items-center gap-2 shrink-0">
                        {target ? (
                          <Badge className={TASK_STATUS_META[target.status].badgeClass}>
                            {TASK_STATUS_META[target.status].label}
                          </Badge>
                        ) : null}
                        <button
                          onClick={() => void handleRemoveDependency(d.id)}
                          className="text-[var(--text-subtle)] hover:text-red-500 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                <div className="flex gap-2">
                  <Select value={newDepId} onChange={(e) => setNewDepId(e.target.value)}>
                    <option value="">Link prerequisite task...</option>
                    {projectTasks
                      .filter((pt) => !deps.some((d) => d.depends_on_task_id === pt.id))
                      .map((pt) => (
                        <option key={pt.id} value={pt.id}>
                          {pt.title}
                        </option>
                      ))}
                  </Select>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!newDepId}
                    onClick={() => void handleAddDependency()}
                  >
                    Link
                  </Button>
                </div>
              </div>

              {/* Attachments */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                    <Paperclip className="h-3.5 w-3.5" />
                    Attachments ({attachments.length})
                  </h3>
                  <label className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer">
                    <Upload className="h-3.5 w-3.5" />
                    {uploading ? "Uploading..." : "Upload Files"}
                    <input
                      type="file"
                      multiple
                      className="sr-only"
                      disabled={uploading}
                      onChange={handleFileUpload}
                    />
                  </label>
                </div>
                {attachments.length > 0 ? (
                  <div className="space-y-1.5">
                    {attachments.map((att) => (
                      <button
                        key={att.id}
                        type="button"
                        onClick={() => setPreviewAttachment(att)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-left text-xs hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
                      >
                        <span className="truncate font-medium text-[var(--text)] hover:text-[var(--accent-text)]">
                          {att.file_name}
                        </span>
                        <span className="shrink-0 text-[var(--text-subtle)] tabular-nums">
                          {formatFileSize(att.file_size)} · Preview
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Comments */}
              <div className="space-y-3">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                  <MessageSquare className="h-3.5 w-3.5" />
                  Comments ({comments.length})
                </h3>
                <div className="space-y-2.5">
                  {comments.map((c) => {
                    const author = c.author_id ? memberMap.get(c.author_id) : null;
                    const canDelete = c.author_id === profile.id || profile.role === "admin";
                    return (
                      <div key={c.id} className="flex gap-2.5">
                        <Avatar user={author} size="sm" className="mt-0.5" />
                        <div className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[var(--text)]">
                              {author?.full_name || "Teammate"}
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] text-[var(--text-subtle)]">
                                {new Date(c.created_at).toLocaleString()}
                              </span>
                              {canDelete ? (
                                <button
                                  onClick={() => void handleDeleteComment(c.id)}
                                  className="text-[var(--text-subtle)] hover:text-red-500 cursor-pointer"
                                  aria-label="Delete comment"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              ) : null}
                            </div>
                          </div>
                          <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--text-muted)]">
                            {c.body}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <form onSubmit={handleAddComment} className="flex gap-2">
                  <Input
                    value={newComment}
                    onChange={(e) => setNewComment(e.target.value)}
                    placeholder="Write a comment for the team..."
                  />
                  <Button type="submit" size="sm">
                    <Send className="h-3.5 w-3.5" />
                    Send
                  </Button>
                </form>
              </div>

              {/* Activity History */}
              <div className="space-y-2 border-t border-[var(--border)] pt-4">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                  <History className="h-3.5 w-3.5" />
                  Activity History
                </h3>
                <div className="space-y-1.5">
                  {activities.length === 0 ? (
                    <p className="text-xs text-[var(--text-subtle)]">No recorded updates yet.</p>
                  ) : (
                    activities.map((a) => {
                      const actor = a.actor_id ? memberMap.get(a.actor_id) : null;
                      return (
                        <div
                          key={a.id}
                          className="flex items-start justify-between gap-3 text-xs text-[var(--text-subtle)]"
                        >
                          <p>
                            <span className="font-medium text-[var(--text)]">
                              {actor?.full_name || "Someone"}
                            </span>{" "}
                            {formatActionLabel(a.action)}
                            {a.new_value ? (
                              <>
                                {" "}
                                <span className="font-medium text-[var(--text-muted)]">
                                  {a.old_value ? `${a.old_value} → ${a.new_value}` : a.new_value}
                                </span>
                              </>
                            ) : null}
                          </p>
                          <span className="shrink-0 text-[10px] tabular-nums">
                            <Calendar className="mr-0.5 inline h-2.5 w-2.5" />
                            {new Date(a.created_at).toLocaleDateString()}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      <FilePreviewModal
        attachment={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
      />
    </div>
  );
}
