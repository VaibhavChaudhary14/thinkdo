"use client";

import * as React from "react";
import { createClient } from "@/lib/supabase/client";
import type {
  ActivityLog,
  NotificationItem,
  Project,
  Task,
  Team,
  UserProfile,
  WorkspaceOption,
  WorkspaceSettings,
} from "@/types/database";

export interface TaskAssigneeRow {
  task_id: string;
  user_id: string;
}

export interface ProjectMemberRow {
  project_id: string;
  user_id: string;
}

interface WorkspaceContextValue {
  profile: UserProfile;
  team: Team;
  workspaces: WorkspaceOption[];
  switchingWorkspace: boolean;
  switchWorkspace: (teamId: string) => Promise<void>;
  settings: WorkspaceSettings;
  members: UserProfile[];
  projects: Project[];
  tasks: Task[];
  assignees: TaskAssigneeRow[];
  projectMembers: ProjectMemberRow[];
  activities: ActivityLog[];
  notifications: NotificationItem[];
  tasksLoaded: boolean;
  unreadCount: number;
  realtimeConnected: boolean;
  dataVersion: number;
  triggerRefresh: () => void;
  openSearch: () => void;
  openQuickAdd: (defaults?: { projectId?: string; parentTaskId?: string; dueDate?: string }) => void;
  openTask: (taskId: string) => void;
  closeTask: () => void;
  activeTaskId: string | null;
  quickAddOpen: boolean;
  quickAddDefaults: { projectId?: string; parentTaskId?: string; dueDate?: string };
  setQuickAddOpen: (open: boolean) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  setUnreadCount: React.Dispatch<React.SetStateAction<number>>;
  setSettings: React.Dispatch<React.SetStateAction<WorkspaceSettings>>;
}

const WorkspaceContext = React.createContext<WorkspaceContextValue | null>(null);

export function useWorkspace() {
  const ctx = React.useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return ctx;
}

export function WorkspaceProvider({
  initialProfile,
  initialTeam,
  initialSettings,
  initialMembers,
  initialProjects,
  initialWorkspaces,
  initialUnreadCount,
  children,
}: {
  initialProfile: UserProfile;
  initialTeam: Team;
  initialSettings: WorkspaceSettings;
  initialMembers: UserProfile[];
  initialProjects: Project[];
  initialWorkspaces: WorkspaceOption[];
  initialUnreadCount: number;
  children: React.ReactNode;
}) {
  const supabase = React.useMemo(() => createClient(), []);
  const [profile] = React.useState<UserProfile>(initialProfile);
  const [team] = React.useState<Team>(initialTeam);
  const [workspaces] = React.useState<WorkspaceOption[]>(initialWorkspaces);
  const [switchingWorkspace, setSwitchingWorkspace] = React.useState(false);
  const [settings, setSettings] = React.useState<WorkspaceSettings>(initialSettings);
  const [members, setMembers] = React.useState<UserProfile[]>(initialMembers);
  const [projects, setProjects] = React.useState<Project[]>(initialProjects);
  const [tasks, setTasks] = React.useState<Task[]>([]);
  const [assignees, setAssignees] = React.useState<TaskAssigneeRow[]>([]);
  const [projectMembers, setProjectMembers] = React.useState<ProjectMemberRow[]>([]);
  const [activities, setActivities] = React.useState<ActivityLog[]>([]);
  const [notifications, setNotifications] = React.useState<NotificationItem[]>([]);
  const [tasksLoaded, setTasksLoaded] = React.useState(false);
  const [unreadCount, setUnreadCount] = React.useState<number>(initialUnreadCount);
  const [realtimeConnected, setRealtimeConnected] = React.useState(false);
  const [dataVersion, setDataVersion] = React.useState(0);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [quickAddOpen, setQuickAddOpen] = React.useState(false);
  const [quickAddDefaults, setQuickAddDefaults] = React.useState<{
    projectId?: string;
    parentTaskId?: string;
    dueDate?: string;
  }>({});
  const [activeTaskId, setActiveTaskId] = React.useState<string | null>(null);

  const debounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  // Shared live workspace snapshot — fetched once in background and kept warm via Realtime.
  // Switching between Dashboard, Projects, My Work, Calendar, Team, and Notifications renders instantaneously from memory.
  const fetchWorkspaceSnapshot = React.useCallback(async () => {
    const [mRes, pRes, tRes, aRes, pmRes, actRes, nRes] = await Promise.all([
      supabase
        .from("users")
        .select("*")
        .eq("team_id", initialTeam.id)
        .order("full_name"),
      supabase
        .from("projects")
        .select("*")
        .eq("team_id", initialTeam.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("tasks")
        .select("*")
        .eq("team_id", initialTeam.id)
        .order("due_date", { ascending: true, nullsFirst: false }),
      supabase
        .from("task_assignees")
        .select("task_id, user_id")
        .eq("team_id", initialTeam.id),
      supabase
        .from("project_members")
        .select("project_id, user_id")
        .eq("team_id", initialTeam.id),
      supabase
        .from("activity_logs")
        .select("*")
        .eq("team_id", initialTeam.id)
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("notifications")
        .select("*")
        .eq("user_id", initialProfile.id)
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

    if (mRes.data) setMembers(mRes.data as UserProfile[]);
    if (pRes.data) setProjects(pRes.data as Project[]);
    if (tRes.data) setTasks(tRes.data as Task[]);
    if (aRes.data) setAssignees(aRes.data as TaskAssigneeRow[]);
    if (pmRes.data) setProjectMembers(pmRes.data as ProjectMemberRow[]);
    if (actRes.data) setActivities(actRes.data as ActivityLog[]);
    if (nRes.data) {
      const list = nRes.data as NotificationItem[];
      setNotifications(list);
      setUnreadCount(list.filter((n) => !n.is_read).length);
    }
    setTasksLoaded(true);
  }, [supabase, initialTeam.id, initialProfile.id]);

  // Preload shared snapshot once on initial mount
  React.useEffect(() => {
    void fetchWorkspaceSnapshot();
  }, [fetchWorkspaceSnapshot]);

  const triggerRefresh = React.useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setDataVersion((v) => v + 1);
      void fetchWorkspaceSnapshot();
    }, 120);
  }, [fetchWorkspaceSnapshot]);

  // Global keyboard shortcuts (Ctrl+K / Cmd+K for search)
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Supabase Realtime collaborative sync across team workspace
  React.useEffect(() => {
    const channel = supabase
      .channel(`thinkdo-team-${initialTeam.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tasks", filter: `team_id=eq.${initialTeam.id}` },
        () => triggerRefresh()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "task_assignees", filter: `team_id=eq.${initialTeam.id}` },
        () => triggerRefresh()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "task_checklists", filter: `team_id=eq.${initialTeam.id}` },
        () => triggerRefresh()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "task_comments", filter: `team_id=eq.${initialTeam.id}` },
        () => triggerRefresh()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "projects", filter: `team_id=eq.${initialTeam.id}` },
        () => triggerRefresh()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "project_members", filter: `team_id=eq.${initialTeam.id}` },
        () => triggerRefresh()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "project_milestones", filter: `team_id=eq.${initialTeam.id}` },
        () => triggerRefresh()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "activity_logs", filter: `team_id=eq.${initialTeam.id}` },
        () => triggerRefresh()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${initialProfile.id}` },
        () => triggerRefresh()
      )
      .subscribe((status) => {
        setRealtimeConnected(status === "SUBSCRIBED");
      });

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      void supabase.removeChannel(channel);
    };
  }, [supabase, initialTeam.id, initialProfile.id, triggerRefresh]);

  const openSearch = React.useCallback(() => setSearchOpen(true), []);
  const openQuickAdd = React.useCallback(
    (defaults?: { projectId?: string; parentTaskId?: string; dueDate?: string }) => {
      setQuickAddDefaults(defaults ?? {});
      setQuickAddOpen(true);
    },
    []
  );
  const openTask = React.useCallback((taskId: string) => setActiveTaskId(taskId), []);
  const closeTask = React.useCallback(() => setActiveTaskId(null), []);

  const switchWorkspace = React.useCallback(
    async (targetTeamId: string) => {
      if (!targetTeamId || targetTeamId === team.id || switchingWorkspace) return;
      setSwitchingWorkspace(true);
      try {
        const { error } = await supabase.rpc("switch_workspace", {
          target_team_id: targetTeamId,
        });
        if (error) {
          throw new Error(error.message);
        }
        window.location.assign("/");
      } catch (err) {
        setSwitchingWorkspace(false);
        const { toast } = await import("sonner");
        toast.error(err instanceof Error ? err.message : "Failed to switch workspace.");
      }
    },
    [supabase, team.id, switchingWorkspace]
  );

  return (
    <WorkspaceContext.Provider
      value={{
        profile,
        team,
        workspaces,
        switchingWorkspace,
        switchWorkspace,
        settings,
        members,
        projects,
        tasks,
        assignees,
        projectMembers,
        activities,
        notifications,
        tasksLoaded,
        unreadCount,
        realtimeConnected,
        dataVersion,
        triggerRefresh,
        openSearch,
        openQuickAdd,
        openTask,
        closeTask,
        activeTaskId,
        quickAddOpen,
        quickAddDefaults,
        setQuickAddOpen,
        searchOpen,
        setSearchOpen,
        setUnreadCount,
        setSettings,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}
