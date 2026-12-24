"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Flag,
  History,
  Kanban,
  Layers,
  ListChecks,
  Paperclip,
  Plus,
  Table2,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/workspace-provider";
import { Avatar, AvatarStack } from "@/components/ui/avatar";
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
  parseTasksFromFile,
  type ParsedImportTask,
} from "@/lib/task-import";
import {
  cn,
  canTransitionTaskStatus,
  formatActionLabel,
  formatFileSize,
  formatShortDate,
  isDateOverdue,
  PROJECT_STATUS_META,
  TASK_PRIORITY_META,
  TASK_PRIORITY_ORDER,
  TASK_STATUS_META,
  TASK_STATUS_ORDER,
} from "@/lib/utils";
import { FilePreviewModal } from "@/components/file-preview-modal";
import { SpreadsheetView } from "@/components/spreadsheet-view";
import type {
  ActivityLog,
  MilestoneStatus,
  Project,
  ProjectMember,
  ProjectMilestone,
  ProjectRole,
  ProjectStatus,
  Task,
  TaskAttachment,
  TaskPriority,
  TaskStatus,
} from "@/types/database";

type WorkspaceTab =
  | "tasks"
  | "board"
  | "sheets"
  | "overview"
  | "timeline"
  | "members"
  | "files"
  | "activity";

export function ProjectWorkspaceView({ projectId }: { projectId: string }) {
  const router = useRouter();
  const supabase = React.useMemo(() => createClient(), []);
  const {
    profile,
    members,
    projects: cachedProjects,
    tasks: cachedTasks,
    assignees: cachedAssignees,
    dataVersion,
    triggerRefresh,
    openQuickAdd,
    openTask,
  } = useWorkspace();

  const initialProj = React.useMemo(
    () => cachedProjects.find((p) => p.id === projectId) ?? null,
    [cachedProjects, projectId]
  );
  const initialTasks = React.useMemo(
    () => cachedTasks.filter((t) => t.project_id === projectId),
    [cachedTasks, projectId]
  );

  const [tab, setTab] = React.useState<WorkspaceTab>("tasks");
  const [loading, setLoading] = React.useState(!initialProj);
  const [project, setProject] = React.useState<Project | null>(initialProj);
  const [tasks, setTasks] = React.useState<Task[]>(initialTasks);
  const [assignees, setAssignees] = React.useState<Array<{ task_id: string; user_id: string }>>(cachedAssignees);
  const [milestones, setMilestones] = React.useState<ProjectMilestone[]>([]);
  const [projMembers, setProjMembers] = React.useState<ProjectMember[]>([]);
  const [projRoles, setProjRoles] = React.useState<ProjectRole[]>([]);
  const [attachments, setAttachments] = React.useState<TaskAttachment[]>([]);
  const [activities, setActivities] = React.useState<ActivityLog[]>([]);
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());

  // Filters
  const [filterStatus, setFilterStatus] = React.useState("all");
  const [filterPriority, setFilterPriority] = React.useState("all");
  const [filterAssignee, setFilterAssignee] = React.useState("all");

  // Inline states
  const [quickSubtaskParent, setQuickSubtaskParent] = React.useState<string | null>(null);
  const [quickSubtaskTitle, setQuickSubtaskTitle] = React.useState("");
  const [bulkOpen, setBulkOpen] = React.useState(false);
  const [bulkParentId, setBulkParentId] = React.useState("");
  const [bulkLines, setBulkLines] = React.useState("");
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const [importOpen, setImportOpen] = React.useState(false);
  const [importTasks, setImportTasks] = React.useState<ParsedImportTask[]>([]);
  const [importParentId, setImportParentId] = React.useState("");
  const [importBusy, setImportBusy] = React.useState(false);
  const [newMilestoneTitle, setNewMilestoneTitle] = React.useState("");
  const [newMilestoneDate, setNewMilestoneDate] = React.useState("");
  const [newRoleName, setNewRoleName] = React.useState("");
  const [addMemberUserId, setAddMemberUserId] = React.useState("");
  const [addMemberRoleId, setAddMemberRoleId] = React.useState("");
  const [addMemberResp, setAddMemberResp] = React.useState("");
  const [uploading, setUploading] = React.useState(false);
  const [dragTaskId, setDragTaskId] = React.useState<string | null>(null);
  const [previewAttachment, setPreviewAttachment] = React.useState<TaskAttachment | null>(null);

  const memberMap = React.useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const roleMap = React.useMemo(() => new Map(projRoles.map((r) => [r.id, r])), [projRoles]);

  const loadProject = React.useCallback(async () => {
    const [pRes, tRes, aRes, mRes, pmRes, prRes, fRes, actRes] = await Promise.all([
      supabase.from("projects").select("*").eq("id", projectId).maybeSingle(),
      supabase
        .from("tasks")
        .select("*")
        .eq("project_id", projectId)
        .order("position")
        .order("created_at"),
      supabase
        .from("task_assignees")
        .select("task_id, user_id")
        .eq("team_id", profile.team_id),
      supabase
        .from("project_milestones")
        .select("*")
        .eq("project_id", projectId)
        .order("sort_order")
        .order("due_date", { ascending: true, nullsFirst: false }),
      supabase.from("project_members").select("*").eq("project_id", projectId),
      supabase.from("project_roles").select("*").eq("project_id", projectId).order("name"),
      supabase
        .from("task_attachments")
        .select("*")
        .eq("project_id", projectId)
        .order("created_at", { ascending: false }),
      supabase
        .from("activity_logs")
        .select("*")
        .eq("project_id", projectId)
        .order("created_at", { ascending: false })
        .limit(40),
    ]);

    const proj = pRes.data as Project | null;
    setProject(proj);
    const tList = (tRes.data ?? []) as Task[];
    setTasks(tList);
    setAssignees((aRes.data ?? []) as Array<{ task_id: string; user_id: string }>);
    setMilestones((mRes.data ?? []) as ProjectMilestone[]);
    setProjMembers((pmRes.data ?? []) as ProjectMember[]);
    setProjRoles((prRes.data ?? []) as ProjectRole[]);
    setAttachments((fRes.data ?? []) as TaskAttachment[]);
    setActivities((actRes.data ?? []) as ActivityLog[]);

    // Expand all major tasks on first load
    setExpanded((prev) => {
      if (prev.size > 0) return prev;
      return new Set(tList.filter((t) => !t.parent_task_id).map((t) => t.id));
    });
    setLoading(false);
  }, [supabase, projectId, profile.team_id]);

  React.useEffect(() => {
    void loadProject();
  }, [loadProject, dataVersion]);

  const assigneeMap = React.useMemo(() => {
    const map = new Map<string, string[]>();
    for (const row of assignees) {
      const list = map.get(row.task_id) ?? [];
      list.push(row.user_id);
      map.set(row.task_id, list);
    }
    return map;
  }, [assignees]);

  const majorTasks = React.useMemo(() => tasks.filter((t) => !t.parent_task_id), [tasks]);
  const subtasksByParent = React.useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const t of tasks) {
      if (!t.parent_task_id) continue;
      const list = map.get(t.parent_task_id) ?? [];
      list.push(t);
      map.set(t.parent_task_id, list);
    }
    return map;
  }, [tasks]);

  const matchesFilter = (t: Task) => {
    if (filterStatus !== "all" && t.status !== filterStatus) return false;
    if (filterPriority !== "all" && t.priority !== filterPriority) return false;
    if (filterAssignee !== "all") {
      const list = assigneeMap.get(t.id) ?? [];
      if (!list.includes(filterAssignee)) return false;
    }
    return true;
  };

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleComplete = async (t: Task) => {
    const nextStatus: TaskStatus = t.status === "completed" ? "to_do" : "completed";
    const check = canTransitionTaskStatus(t.status, nextStatus, profile.role);
    if (!check.allowed) {
      toast.error(check.reason || "Status transition not allowed.");
      return;
    }
    const { data, error } = await supabase
      .from("tasks")
      .update({ status: nextStatus })
      .eq("id", t.id)
      .eq("version", t.version)
      .select("*")
      .maybeSingle();

    if (error) {
      toast.error(error.message);
      return;
    }
    if (!data) {
      toast.error("Task changed by a teammate — refreshed latest state.");
      void loadProject();
      return;
    }

    await supabase.from("activity_logs").insert({
      team_id: profile.team_id,
      project_id: projectId,
      task_id: t.id,
      actor_id: profile.id,
      action:
        t.status === "completed"
          ? "reopened_task"
          : nextStatus === "completed"
          ? "completed_task"
          : "updated_status",
      entity_type: "task",
      entity_id: t.id,
      field_name: "status",
      old_value: t.status,
      new_value: nextStatus,
    });

    triggerRefresh();
  };

  const moveTaskStatus = async (taskId: string, nextStatus: TaskStatus) => {
    const target = tasks.find((t) => t.id === taskId);
    if (!target || target.status === nextStatus) return;
    const check = canTransitionTaskStatus(target.status, nextStatus, profile.role);
    if (!check.allowed) {
      toast.error(check.reason || "Status transition not allowed.");
      return;
    }
    const { data, error } = await supabase
      .from("tasks")
      .update({ status: nextStatus })
      .eq("id", taskId)
      .select("*")
      .maybeSingle();
    if (error || !data) {
      toast.error(error?.message || "Could not update status.");
      return;
    }
    await supabase.from("activity_logs").insert({
      team_id: profile.team_id,
      project_id: projectId,
      task_id: taskId,
      actor_id: profile.id,
      action:
        target.status === "completed"
          ? "reopened_task"
          : nextStatus === "completed"
          ? "completed_task"
          : "updated_status",
      entity_type: "task",
      entity_id: taskId,
      field_name: "status",
      old_value: target.status,
      new_value: nextStatus,
    });
    setTasks((prev) => prev.map((t) => (t.id === taskId ? (data as Task) : t)));
    triggerRefresh();
  };

  const handleQuickSubtask = async (parentId: string) => {
    if (!quickSubtaskTitle.trim()) return;
    const existing = subtasksByParent.get(parentId) ?? [];
    const { error } = await supabase.from("tasks").insert({
      team_id: profile.team_id,
      project_id: projectId,
      parent_task_id: parentId,
      title: quickSubtaskTitle.trim(),
      created_by: profile.id,
      status: "to_do",
      priority: "medium",
      position: existing.length + 1,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    setQuickSubtaskTitle("");
    setQuickSubtaskParent(null);
    setExpanded((prev) => new Set(prev).add(parentId));
    triggerRefresh();
  };

  const handleBulkAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const lines = bulkLines
      .split("\n")
      .map((l) => l.trim().replace(/^[-*•]\s*/, ""))
      .filter(Boolean);
    if (lines.length === 0) return;

    setBulkBusy(true);
    try {
      const { error } = await supabase.from("tasks").insert(
        lines.map((line, i) => ({
          team_id: profile.team_id,
          project_id: projectId,
          parent_task_id: bulkParentId || null,
          title: line,
          created_by: profile.id,
          status: "to_do" as TaskStatus,
          priority: "medium" as TaskPriority,
          position: i + 1,
        }))
      );
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success(`Added ${lines.length} tasks.`);
      setBulkLines("");
      setBulkOpen(false);
      triggerRefresh();
    } finally {
      setBulkBusy(false);
    }
  };

  const updateProjectField = async (updates: Partial<Project>) => {
    if (!project) return;
    const { data, error } = await supabase
      .from("projects")
      .update(updates)
      .eq("id", project.id)
      .select("*")
      .maybeSingle();
    if (error || !data) {
      toast.error(error?.message || "Could not update project.");
      return;
    }
    setProject(data as Project);
    toast.success("Project updated.");
    triggerRefresh();
  };

  const handleDeleteProject = async () => {
    if (!project) return;
    if (!window.confirm(`Permanently delete project "${project.name}" and all its tasks?`)) return;
    const { error } = await supabase.from("projects").delete().eq("id", project.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Project deleted.");
    triggerRefresh();
    router.push("/projects");
  };

  const handleAddMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMilestoneTitle.trim()) return;
    const { error } = await supabase.from("project_milestones").insert({
      team_id: profile.team_id,
      project_id: projectId,
      title: newMilestoneTitle.trim(),
      due_date: newMilestoneDate || null,
      sort_order: milestones.length + 1,
      created_by: profile.id,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    setNewMilestoneTitle("");
    setNewMilestoneDate("");
    triggerRefresh();
  };

  const cycleMilestoneStatus = async (m: ProjectMilestone) => {
    const order: MilestoneStatus[] = ["pending", "in_progress", "completed"];
    const next = order[(order.indexOf(m.status) + 1) % order.length];
    await supabase.from("project_milestones").update({ status: next }).eq("id", m.id);
    triggerRefresh();
  };

  const handleAddRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoleName.trim()) return;
    const { error } = await supabase.from("project_roles").insert({
      team_id: profile.team_id,
      project_id: projectId,
      name: newRoleName.trim(),
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    setNewRoleName("");
    triggerRefresh();
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addMemberUserId) return;
    const { error } = await supabase.from("project_members").upsert(
      {
        team_id: profile.team_id,
        project_id: projectId,
        user_id: addMemberUserId,
        project_role_id: addMemberRoleId || null,
        responsibility: addMemberResp.trim(),
      },
      { onConflict: "project_id,user_id" }
    );
    if (error) {
      toast.error(error.message);
      return;
    }
    setAddMemberUserId("");
    setAddMemberRoleId("");
    setAddMemberResp("");
    toast.success("Member updated on project.");
    triggerRefresh();
  };

  const handleProjectUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setUploading(true);
    try {
      let uploadedCount = 0;
      for (const file of files) {
        const form = new FormData();
        form.append("file", file);
        form.append("project_id", projectId);
        const res = await fetch("/api/attachments/upload", { method: "POST", body: form });
        const data = await res.json();
        if (!res.ok) {
          toast.error(`${file.name}: ${data.error || "Upload failed"}`);
          continue;
        }
        uploadedCount++;
      }
      if (uploadedCount > 0) {
        toast.success(
          uploadedCount === 1 ? "File attached." : `${uploadedCount} files attached.`
        );
        triggerRefresh();
      }
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleImportTasksFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = await parseTasksFromFile(file, members);
      if (parsed.length === 0) {
        toast.error("No task rows found in that file.");
        return;
      }
      setImportTasks(parsed);
      setImportParentId("");
      setImportOpen(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not read task file.");
    } finally {
      e.target.value = "";
    }
  };

  const handleConfirmImportTasks = async (e: React.FormEvent) => {
    e.preventDefault();
    if (importTasks.length === 0) return;
    setImportBusy(true);
    try {
      const rowsToInsert = importTasks.map((t, idx) => ({
        team_id: profile.team_id,
        project_id: projectId,
        parent_task_id: importParentId || null,
        title: t.title,
        description: t.description,
        priority: t.priority,
        status: t.status,
        start_date: t.start_date,
        due_date: t.due_date,
        created_by: profile.id,
        position: idx + 1,
      }));

      const { data: inserted, error } = await supabase
        .from("tasks")
        .insert(rowsToInsert)
        .select("id");

      if (error || !inserted) {
        toast.error(error?.message || "Failed to import tasks.");
        return;
      }

      const assigneeRows: Array<{
        team_id: string;
        task_id: string;
        user_id: string;
        assigned_by: string;
      }> = [];

      inserted.forEach((createdTask, idx) => {
        const parsed = importTasks[idx];
        if (!parsed) return;
        for (const uid of parsed.assigneeIds) {
          assigneeRows.push({
            team_id: profile.team_id,
            task_id: createdTask.id,
            user_id: uid,
            assigned_by: profile.id,
          });
        }
      });

      if (assigneeRows.length > 0) {
        const { error: assignErr } = await supabase
          .from("task_assignees")
          .insert(assigneeRows);
        if (assignErr) {
          toast.error(`Tasks created, but some assignments failed: ${assignErr.message}`);
        }
      }

      await supabase.from("activity_logs").insert({
        team_id: profile.team_id,
        project_id: projectId,
        actor_id: profile.id,
        action: "created_task",
        entity_type: "project",
        entity_id: projectId,
        new_value: `Imported ${inserted.length} tasks from CSV/Excel`,
      });

      // Notify assigned teammates via Telegram (non-blocking)
      inserted.forEach((createdTask, idx) => {
        const parsed = importTasks[idx];
        if (!parsed || parsed.assigneeIds.length === 0) return;
        void fetch("/api/telegram/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "task_event",
            taskId: createdTask.id,
            recipientIds: parsed.assigneeIds,
            eventType: "task_assigned",
          }),
        }).catch(() => {});
      });

      const assignedTaskCount = importTasks.filter((t) => t.assigneeIds.length > 0).length;
      toast.success(
        `Imported ${inserted.length} tasks (${assignedTaskCount} assigned automatically).`
      );
      setImportOpen(false);
      setImportTasks([]);
      triggerRefresh();
    } finally {
      setImportBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 text-center text-sm text-[var(--text-subtle)]">
        Loading project workspace...
      </div>
    );
  }

  if (!project) {
    return (
      <Card className="py-16 text-center space-y-3">
        <p className="text-sm font-medium text-[var(--text)]">Project not found.</p>
        <Link href="/projects">
          <Button variant="outline" size="sm">
            Back to Projects
          </Button>
        </Link>
      </Card>
    );
  }

  const totalTasks = tasks.length;
  const completedTasks = tasks.filter((t) => t.status === "completed").length;
  const projectPct =
    totalTasks > 0
      ? Math.round((completedTasks / totalTasks) * 100)
      : project.status === "completed"
      ? 100
      : 0;

  const tabs: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "tasks", label: "Tasks & Subtasks", icon: ListChecks },
    { id: "board", label: "Kanban Board", icon: Kanban },
    { id: "sheets", label: "Sheets", icon: Table2 },
    { id: "overview", label: "Overview", icon: Layers },
    { id: "timeline", label: "Timeline", icon: Calendar },
    { id: "members", label: "Members", icon: Users },
    { id: "files", label: "Files", icon: Paperclip },
    { id: "activity", label: "Activity", icon: History },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="space-y-3">
        <Link
          href="/projects"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-subtle)] hover:text-[var(--text)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Projects
        </Link>

        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className="h-3.5 w-3.5 shrink-0 rounded"
                style={{ backgroundColor: project.color }}
              />
              <h1 className="text-3xl font-semibold tracking-tight text-[var(--text)]">
                {project.name}
              </h1>
              <Badge className={PROJECT_STATUS_META[project.status].badgeClass}>
                {PROJECT_STATUS_META[project.status].label}
              </Badge>
              <Badge className={TASK_PRIORITY_META[project.priority].badgeClass}>
                {TASK_PRIORITY_META[project.priority].label}
              </Badge>
            </div>
            {project.objective ? (
              <p className="text-sm text-[var(--text-muted)] max-w-3xl">
                {project.objective}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={() => setBulkOpen(true)}>
              Bulk Add
            </Button>
            <Button size="sm" onClick={() => openQuickAdd({ projectId: project.id })}>
              <Plus className="h-4 w-4" />
              Add Task
            </Button>
            {profile.role === "admin" ? (
              <Button
                variant="ghost"
                size="icon"
                title="Delete project"
                onClick={handleDeleteProject}
                className="hover:text-red-500"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            ) : null}
          </div>
        </div>

        {/* Project Progress Strip */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <span className="text-xs font-semibold text-[var(--text)] tabular-nums shrink-0">
              {projectPct}%
            </span>
            <ProgressBar value={projectPct} color={project.color} className="h-2" />
            <span className="text-xs text-[var(--text-subtle)] tabular-nums shrink-0">
              {completedTasks}/{totalTasks} complete
            </span>
          </div>
          <div className="flex items-center gap-4 text-xs text-[var(--text-subtle)] shrink-0">
            <span className="tabular-nums">
              Start: {formatShortDate(project.start_date)}
            </span>
            <span className="tabular-nums">
              Target: {formatShortDate(project.due_date)}
            </span>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--border)]">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={cn(
                "inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer",
                active
                  ? "border-[var(--accent)] text-[var(--accent-text)]"
                  : "border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB: HIERARCHICAL TASKS */}
      {tab === "tasks" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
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
              value={filterAssignee}
              onChange={(e) => setFilterAssignee(e.target.value)}
              className="w-40 h-8 text-xs"
            >
              <option value="all">All Members</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name}
                </option>
              ))}
            </Select>
            <label className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              Import Tasks (CSV / XLSX)
              <input
                type="file"
                accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                className="sr-only"
                onChange={handleImportTasksFile}
              />
            </label>
          </div>

          <div className="space-y-3">
            {majorTasks.length === 0 ? (
              <Card className="py-12 text-center space-y-2">
                <p className="text-sm font-medium text-[var(--text)]">
                  No major tasks yet
                </p>
                <Button size="sm" onClick={() => openQuickAdd({ projectId: project.id })}>
                  <Plus className="h-4 w-4" />
                  Add First Major Task
                </Button>
              </Card>
            ) : (
              majorTasks.map((mt) => {
                const subs = subtasksByParent.get(mt.id) ?? [];
                const filteredSubs = subs.filter(matchesFilter);
                const parentMatch = matchesFilter(mt);
                if (!parentMatch && filteredSubs.length === 0) return null;

                const subDone = subs.filter((s) => s.status === "completed").length;
                const progress =
                  subs.length > 0
                    ? Math.round((subDone / subs.length) * 100)
                    : mt.status === "completed"
                    ? 100
                    : 0;
                const isOpen = expanded.has(mt.id);
                const mtAssignees = (assigneeMap.get(mt.id) ?? [])
                  .map((id) => memberMap.get(id))
                  .filter((u): u is NonNullable<typeof u> => Boolean(u));

                return (
                  <Card key={mt.id} className="overflow-hidden">
                    {/* Major task header row */}
                    <div className="flex flex-wrap items-center gap-3 px-4 py-3 bg-[var(--surface)] hover:bg-[var(--surface-hover)]/50 transition-colors">
                      <button
                        onClick={() => toggleExpand(mt.id)}
                        className="rounded p-0.5 text-[var(--text-subtle)] hover:text-[var(--text)] cursor-pointer"
                        aria-label={isOpen ? "Collapse subtasks" : "Expand subtasks"}
                      >
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </button>

                      <button
                        onClick={() => void toggleComplete(mt)}
                        className={cn(
                          "flex h-4 w-4 shrink-0 items-center justify-center rounded border cursor-pointer",
                          mt.status === "completed"
                            ? "border-emerald-600 bg-emerald-600 text-white"
                            : "border-[var(--border-strong)]"
                        )}
                        aria-label="Toggle task complete"
                      >
                        {mt.status === "completed" ? <Check className="h-3 w-3" /> : null}
                      </button>

                      <button
                        onClick={() => openTask(mt.id)}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div
                          className={cn(
                            "text-sm font-semibold truncate",
                            mt.status === "completed"
                              ? "line-through text-[var(--text-subtle)]"
                              : "text-[var(--text)]"
                          )}
                        >
                          {mt.title}
                        </div>
                        {subs.length > 0 ? (
                          <div className="mt-1 flex items-center gap-2 max-w-xs">
                            <ProgressBar value={progress} color={project.color} className="h-1" />
                            <span className="text-[11px] font-medium text-[var(--text-subtle)] tabular-nums shrink-0">
                              {subDone}/{subs.length} ({progress}%)
                            </span>
                          </div>
                        ) : null}
                      </button>

                      <div className="flex items-center gap-2.5 ml-auto">
                        <AvatarStack users={mtAssignees} max={3} />
                        <Badge className={TASK_PRIORITY_META[mt.priority].badgeClass}>
                          {TASK_PRIORITY_META[mt.priority].label}
                        </Badge>
                        <Badge className={TASK_STATUS_META[mt.status].badgeClass}>
                          {TASK_STATUS_META[mt.status].label}
                        </Badge>
                        <span
                          className={cn(
                            "hidden sm:inline w-20 text-right text-xs tabular-nums",
                            isDateOverdue(mt.due_date, mt.status)
                              ? "font-semibold text-red-600 dark:text-red-400"
                              : "text-[var(--text-subtle)]"
                          )}
                        >
                          {formatShortDate(mt.due_date)}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setQuickSubtaskParent(mt.id);
                            setExpanded((prev) => new Set(prev).add(mt.id));
                          }}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Subtask
                        </Button>
                      </div>
                    </div>

                    {/* Subtasks list */}
                    {isOpen ? (
                      <div className="border-t border-[var(--border)] bg-[var(--bg)]/50 divide-y divide-[var(--border)]/70">
                        {filteredSubs.map((sub) => {
                          const sAssignees = (assigneeMap.get(sub.id) ?? [])
                            .map((id) => memberMap.get(id))
                            .filter((u): u is NonNullable<typeof u> => Boolean(u));
                          return (
                            <div
                              key={sub.id}
                              className="flex flex-wrap items-center gap-3 pl-11 pr-4 py-2.5 hover:bg-[var(--surface-hover)] transition-colors"
                            >
                              <button
                                onClick={() => void toggleComplete(sub)}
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
                                  "min-w-0 flex-1 text-left text-sm truncate cursor-pointer",
                                  sub.status === "completed"
                                    ? "line-through text-[var(--text-subtle)]"
                                    : "text-[var(--text)]"
                                )}
                              >
                                {sub.title}
                              </button>
                              <div className="flex items-center gap-2.5 ml-auto">
                                <AvatarStack users={sAssignees} max={2} />
                                <Badge className={TASK_PRIORITY_META[sub.priority].badgeClass}>
                                  {TASK_PRIORITY_META[sub.priority].label}
                                </Badge>
                                <Badge className={TASK_STATUS_META[sub.status].badgeClass}>
                                  {TASK_STATUS_META[sub.status].label}
                                </Badge>
                                <span
                                  className={cn(
                                    "hidden sm:inline w-20 text-right text-xs tabular-nums",
                                    isDateOverdue(sub.due_date, sub.status)
                                      ? "font-semibold text-red-600 dark:text-red-400"
                                      : "text-[var(--text-subtle)]"
                                  )}
                                >
                                  {formatShortDate(sub.due_date)}
                                </span>
                              </div>
                            </div>
                          );
                        })}

                        {quickSubtaskParent === mt.id ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleQuickSubtask(mt.id);
                            }}
                            className="flex items-center gap-2 pl-11 pr-4 py-2"
                          >
                            <Input
                              autoFocus
                              value={quickSubtaskTitle}
                              onChange={(e) => setQuickSubtaskTitle(e.target.value)}
                              placeholder="Subtask title..."
                              className="h-8 text-xs"
                            />
                            <Button type="submit" size="sm">
                              Add
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setQuickSubtaskParent(null);
                                setQuickSubtaskTitle("");
                              }}
                            >
                              Cancel
                            </Button>
                          </form>
                        ) : null}
                      </div>
                    ) : null}
                  </Card>
                );
              })
            )}
          </div>
        </div>
      ) : null}

      {/* TAB: KANBAN BOARD */}
      {tab === "board" ? (
        <div className="flex gap-3 overflow-x-auto pb-4">
          {TASK_STATUS_ORDER.map((statusKey) => {
            const colTasks = tasks.filter((t) => t.status === statusKey && matchesFilter(t));
            return (
              <div
                key={statusKey}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragTaskId) {
                    void moveTaskStatus(dragTaskId, statusKey);
                    setDragTaskId(null);
                  }
                }}
                className={cn(
                  "flex w-72 shrink-0 flex-col rounded-xl border border-[var(--border)] border-t-4 bg-[var(--surface-muted)]/50",
                  TASK_STATUS_META[statusKey].columnColor
                )}
              >
                <div className="flex items-center justify-between px-3 py-2.5 border-b border-[var(--border)]">
                  <span className="text-xs font-semibold text-[var(--text)]">
                    {TASK_STATUS_META[statusKey].label}
                  </span>
                  <span className="rounded-full bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-subtle)] tabular-nums">
                    {colTasks.length}
                  </span>
                </div>
                <div className="flex-1 space-y-2 p-2 min-h-[260px]">
                  {colTasks.map((t) => {
                    const tAssignees = (assigneeMap.get(t.id) ?? [])
                      .map((id) => memberMap.get(id))
                      .filter((u): u is NonNullable<typeof u> => Boolean(u));
                    return (
                      <div
                        key={t.id}
                        draggable
                        onDragStart={() => setDragTaskId(t.id)}
                        onClick={() => openTask(t.id)}
                        className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 shadow-xs hover:border-[var(--border-strong)] cursor-pointer space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--text)] leading-snug">
                            {t.title}
                          </span>
                        </div>
                        {t.parent_task_id ? (
                          <div className="text-[10px] text-[var(--text-subtle)]">
                            Subtask
                          </div>
                        ) : null}
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <AvatarStack users={tAssignees} max={2} />
                          <div className="flex items-center gap-1.5">
                            <Badge className={TASK_PRIORITY_META[t.priority].badgeClass}>
                              {TASK_PRIORITY_META[t.priority].label}
                            </Badge>
                            {t.due_date ? (
                              <span
                                className={cn(
                                  "text-[10px] tabular-nums",
                                  isDateOverdue(t.due_date, t.status)
                                    ? "font-semibold text-red-500"
                                    : "text-[var(--text-subtle)]"
                                )}
                              >
                                {formatShortDate(t.due_date)}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {/* TAB: OVERVIEW & MILESTONES */}
      {tab === "overview" ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <Card className="lg:col-span-2 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[var(--text)]">Project Details</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-subtle)]">
                  Status
                </label>
                <Select
                  value={project.status}
                  onChange={(e) =>
                    void updateProjectField({ status: e.target.value as ProjectStatus })
                  }
                >
                  {Object.entries(PROJECT_STATUS_META).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-subtle)]">
                  Priority
                </label>
                <Select
                  value={project.priority}
                  onChange={(e) =>
                    void updateProjectField({ priority: e.target.value as TaskPriority })
                  }
                >
                  {TASK_PRIORITY_ORDER.map((pr) => (
                    <option key={pr} value={pr}>
                      {TASK_PRIORITY_META[pr].label}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-subtle)]">
                  Start Date
                </label>
                <Input
                  type="date"
                  value={project.start_date || ""}
                  onChange={(e) =>
                    void updateProjectField({ start_date: e.target.value || null })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-subtle)]">
                  Expected Completion
                </label>
                <Input
                  type="date"
                  value={project.due_date || ""}
                  onChange={(e) =>
                    void updateProjectField({ due_date: e.target.value || null })
                  }
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-subtle)]">
                Objective
              </label>
              <Textarea
                rows={2}
                defaultValue={project.objective}
                onBlur={(e) => {
                  if (e.target.value !== project.objective) {
                    void updateProjectField({ objective: e.target.value });
                  }
                }}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-subtle)]">
                Description
              </label>
              <Textarea
                rows={3}
                defaultValue={project.description}
                onBlur={(e) => {
                  if (e.target.value !== project.description) {
                    void updateProjectField({ description: e.target.value });
                  }
                }}
              />
            </div>
          </Card>

          <Card className="p-5 space-y-4">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
              <Flag className="h-4 w-4 text-[var(--accent)]" />
              Milestones
            </h2>
            <div className="space-y-2">
              {milestones.length === 0 ? (
                <p className="text-xs text-[var(--text-subtle)]">No milestones added yet.</p>
              ) : (
                milestones.map((ms) => (
                  <button
                    key={ms.id}
                    onClick={() => void cycleMilestoneStatus(ms)}
                    className="flex w-full items-start justify-between gap-2 rounded-lg border border-[var(--border)] p-3 text-left hover:bg-[var(--surface-hover)] cursor-pointer"
                  >
                    <div>
                      <div className="text-xs font-semibold text-[var(--text)]">
                        {ms.title}
                      </div>
                      <div className="text-[11px] text-[var(--text-subtle)] tabular-nums">
                        {formatShortDate(ms.due_date)}
                      </div>
                    </div>
                    <Badge
                      className={
                        ms.status === "completed"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300"
                          : ms.status === "in_progress"
                          ? "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300"
                          : "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-500/15 dark:text-slate-300"
                      }
                    >
                      {ms.status.replace("_", " ")}
                    </Badge>
                  </button>
                ))
              )}
            </div>
            <form onSubmit={handleAddMilestone} className="space-y-2 pt-2 border-t border-[var(--border)]">
              <Input
                value={newMilestoneTitle}
                onChange={(e) => setNewMilestoneTitle(e.target.value)}
                placeholder="New milestone title..."
                className="h-8 text-xs"
              />
              <div className="flex gap-2">
                <Input
                  type="date"
                  value={newMilestoneDate}
                  onChange={(e) => setNewMilestoneDate(e.target.value)}
                  className="h-8 text-xs"
                />
                <Button type="submit" size="sm">
                  Add
                </Button>
              </div>
            </form>
          </Card>
        </div>
      ) : null}

      {/* TAB: TIMELINE */}
      {tab === "timeline" ? (
        <Card className="p-5 space-y-3 overflow-x-auto">
          <h2 className="text-sm font-semibold text-[var(--text)]">Project Schedule</h2>
          <div className="space-y-2 min-w-[560px]">
            {majorTasks.map((mt) => {
              const subs = subtasksByParent.get(mt.id) ?? [];
              const done = subs.filter((s) => s.status === "completed").length;
              const pct = subs.length > 0 ? Math.round((done / subs.length) * 100) : mt.status === "completed" ? 100 : 0;
              return (
                <button
                  key={mt.id}
                  onClick={() => openTask(mt.id)}
                  className="flex w-full items-center gap-4 rounded-lg border border-[var(--border)] px-4 py-3 text-left hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  <div className="w-56 shrink-0">
                    <div className="truncate text-sm font-medium text-[var(--text)]">
                      {mt.title}
                    </div>
                    <div className="text-[11px] text-[var(--text-subtle)] tabular-nums">
                      {formatShortDate(mt.start_date)} → {formatShortDate(mt.due_date)}
                    </div>
                  </div>
                  <div className="flex-1">
                    <ProgressBar value={pct} color={project.color} className="h-3" />
                  </div>
                  <span className="w-12 text-right text-xs font-semibold tabular-nums">
                    {pct}%
                  </span>
                </button>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* TAB: MEMBERS & ROLES */}
      {tab === "members" ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <Card className="lg:col-span-2 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[var(--text)]">
              Assigned Project Team ({projMembers.length})
            </h2>
            <div className="divide-y divide-[var(--border)]">
              {projMembers.map((pm) => {
                const u = memberMap.get(pm.user_id);
                const role = pm.project_role_id ? roleMap.get(pm.project_role_id) : null;
                return (
                  <div key={pm.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar user={u} size="md" />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-[var(--text)]">
                          {u?.full_name || "Member"}
                        </div>
                        <div className="truncate text-xs text-[var(--text-subtle)]">
                          {pm.responsibility || u?.designation}
                        </div>
                      </div>
                    </div>
                    {role ? (
                      <Badge className="bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300">
                        {role.name}
                      </Badge>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <form onSubmit={handleAddMember} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-3 border-t border-[var(--border)]">
              <Select
                value={addMemberUserId}
                onChange={(e) => setAddMemberUserId(e.target.value)}
                required
              >
                <option value="">Select member...</option>
                {members
                  .filter((m) => m.is_active)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name}
                    </option>
                  ))}
              </Select>
              <Select
                value={addMemberRoleId}
                onChange={(e) => setAddMemberRoleId(e.target.value)}
              >
                <option value="">Project role...</option>
                {projRoles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
              <Input
                value={addMemberResp}
                onChange={(e) => setAddMemberResp(e.target.value)}
                placeholder="Responsibility"
              />
              <Button type="submit" size="sm">
                Assign
              </Button>
            </form>
          </Card>

          <Card className="p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text)]">Project Roles</h2>
            <div className="space-y-2">
              {projRoles.map((r) => (
                <div
                  key={r.id}
                  className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-medium text-[var(--text)]"
                >
                  {r.name}
                </div>
              ))}
            </div>
            <form onSubmit={handleAddRole} className="flex gap-2 pt-2 border-t border-[var(--border)]">
              <Input
                value={newRoleName}
                onChange={(e) => setNewRoleName(e.target.value)}
                placeholder="e.g., QA Owner"
                className="h-8 text-xs"
              />
              <Button type="submit" size="sm">
                Add
              </Button>
            </form>
          </Card>
        </div>
      ) : null}

      {/* TAB: SPREADSHEETS */}
      {tab === "sheets" ? <SpreadsheetView projectId={projectId} /> : null}

      {/* TAB: FILES */}
      {tab === "files" ? (
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text)]">
              Project Attachments ({attachments.length})
            </h2>
            <label className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              {uploading ? "Uploading..." : "Upload Files"}
              <input
                type="file"
                multiple
                className="sr-only"
                disabled={uploading}
                onChange={handleProjectUpload}
              />
            </label>
          </div>
          {attachments.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--text-subtle)]">
              No files uploaded to this project yet.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {attachments.map((att) => (
                <button
                  key={att.id}
                  type="button"
                  onClick={() => setPreviewAttachment(att)}
                  className="flex w-full items-center justify-between gap-3 py-3 text-left text-xs hover:text-[var(--accent-text)] cursor-pointer transition-colors"
                >
                  <span className="truncate font-medium">{att.file_name}</span>
                  <span className="shrink-0 text-[var(--text-subtle)] tabular-nums">
                    {formatFileSize(att.file_size)} · Preview
                  </span>
                </button>
              ))}
            </div>
          )}
        </Card>
      ) : null}

      {/* TAB: ACTIVITY */}
      {tab === "activity" ? (
        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[var(--text)]">Activity History</h2>
          <div className="divide-y divide-[var(--border)]">
            {activities.map((a) => {
              const actor = a.actor_id ? memberMap.get(a.actor_id) : null;
              return (
                <div key={a.id} className="flex items-start gap-2.5 py-2.5 text-xs">
                  <Avatar user={actor} size="xs" className="mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <span className="font-medium text-[var(--text)]">
                      {actor?.full_name || "Teammate"}
                    </span>{" "}
                    <span className="text-[var(--text-muted)]">
                      {formatActionLabel(a.action)}
                    </span>{" "}
                    {a.new_value ? (
                      <span className="font-medium text-[var(--text)]">
                        {a.old_value ? `${a.old_value} → ${a.new_value}` : a.new_value}
                      </span>
                    ) : null}
                  </div>
                  <span className="shrink-0 text-[10px] text-[var(--text-subtle)] tabular-nums">
                    {new Date(a.created_at).toLocaleString()}
                  </span>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* Bulk Add Modal */}
      <Modal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title="Bulk Add Tasks"
        description="Paste one task per line to quickly populate this project."
      >
        <form onSubmit={handleBulkAdd} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Add under Major Task (Optional)
            </label>
            <Select
              value={bulkParentId}
              onChange={(e) => setBulkParentId(e.target.value)}
            >
              <option value="">Create as Major Tasks</option>
              {majorTasks.map((mt) => (
                <option key={mt.id} value={mt.id}>
                  {mt.title}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Task Titles (one per line)
            </label>
            <Textarea
              rows={6}
              value={bulkLines}
              onChange={(e) => setBulkLines(e.target.value)}
              placeholder={"Prepare design references\nCreate homepage wireframe\nDesign mobile layout"}
              required
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setBulkOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={bulkBusy}>
              {bulkBusy ? "Adding..." : "Add Tasks"}
            </Button>
          </div>
        </form>
      </Modal>
      {/* Import Tasks Preview Modal */}
      <Modal
        open={importOpen}
        onClose={() => !importBusy && setImportOpen(false)}
        title={`Import ${importTasks.length} Tasks`}
        description="Review parsed tasks and auto-matched team members before creating them."
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleConfirmImportTasks} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Add under Major Task (Optional)
            </label>
            <Select
              value={importParentId}
              onChange={(e) => setImportParentId(e.target.value)}
            >
              <option value="">Create as Major Tasks</option>
              {majorTasks.map((mt) => (
                <option key={mt.id} value={mt.id}>
                  {mt.title}
                </option>
              ))}
            </Select>
          </div>

          <div className="max-h-80 overflow-y-auto rounded-lg border border-[var(--border)]">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[var(--surface-muted)] text-[var(--text-subtle)]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Task</th>
                  <th className="px-3 py-2 font-semibold">Assigned To</th>
                  <th className="px-3 py-2 font-semibold">Priority</th>
                  <th className="px-3 py-2 font-semibold">Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {importTasks.map((t, idx) => (
                  <tr key={t.rowNumber} className="hover:bg-[var(--surface-hover)]/40">
                    <td className="px-3 py-2">
                      <div className="font-medium text-[var(--text)]">{t.title}</div>
                      {t.rawAssigneeText && t.unmatchedNames.length > 0 ? (
                        <div className="text-[10px] text-amber-600 dark:text-amber-400">
                          Unmatched: {t.unmatchedNames.join(", ")}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">
                      <Select
                        value={t.assigneeIds[0] ?? ""}
                        onChange={(e) => {
                          const val = e.target.value;
                          setImportTasks((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, assigneeIds: val ? [val] : [] }
                                : item
                            )
                          );
                        }}
                        className="h-7 w-40 text-xs"
                      >
                        <option value="">Unassigned</option>
                        {members.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.full_name}
                          </option>
                        ))}
                      </Select>
                      {t.assigneeIds.length > 1 ? (
                        <div className="mt-0.5 text-[10px] text-[var(--text-subtle)]">
                          +{t.assigneeIds.length - 1} more matched (
                          {t.assigneeIds
                            .map((id) => memberMap.get(id)?.full_name)
                            .filter(Boolean)
                            .join(", ")}
                          )
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 capitalize text-[var(--text-muted)]">
                      {t.priority}
                    </td>
                    <td className="px-3 py-2 tabular-nums text-[var(--text-muted)]">
                      {t.due_date || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[var(--text-subtle)]">
              {importTasks.filter((t) => t.assigneeIds.length > 0).length} of{" "}
              {importTasks.length} tasks matched to team members
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="ghost"
                disabled={importBusy}
                onClick={() => setImportOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={importBusy}>
                {importBusy ? "Importing..." : `Import ${importTasks.length} Tasks`}
              </Button>
            </div>
          </div>
        </form>
      </Modal>

      <FilePreviewModal
        attachment={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
      />
    </div>
  );
}
