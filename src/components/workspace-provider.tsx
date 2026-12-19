"use client";

import * as React from "react";
import { createClient } from "@/lib/supabase/client";
import type { Project, Team, UserProfile, WorkspaceSettings } from "@/types/database";

interface WorkspaceContextValue {
  profile: UserProfile;
  team: Team;
  settings: WorkspaceSettings;
  members: UserProfile[];
  projects: Project[];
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
  initialUnreadCount,
  children,
}: {
  initialProfile: UserProfile;
  initialTeam: Team;
  initialSettings: WorkspaceSettings;
  initialMembers: UserProfile[];
  initialProjects: Project[];
  initialUnreadCount: number;
  children: React.ReactNode;
}) {
  const supabase = React.useMemo(() => createClient(), []);
  const [profile] = React.useState<UserProfile>(initialProfile);
  const [team] = React.useState<Team>(initialTeam);
  const [settings, setSettings] = React.useState<WorkspaceSettings>(initialSettings);
  const [members, setMembers] = React.useState<UserProfile[]>(initialMembers);
  const [projects, setProjects] = React.useState<Project[]>(initialProjects);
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

  const fetchShellData = React.useCallback(async () => {
    const [{ data: m }, { data: p }, { count }] = await Promise.all([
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
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", initialProfile.id)
        .eq("is_read", false),
    ]);
    if (m) setMembers(m as UserProfile[]);
    if (p) setProjects(p as Project[]);
    if (typeof count === "number") setUnreadCount(count);
  }, [supabase, initialTeam.id, initialProfile.id]);

  const triggerRefresh = React.useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setDataVersion((v) => v + 1);
      void fetchShellData();
    }, 180);
  }, [fetchShellData]);

  // Global keyboard shortcuts (Ctrl+K / Cmd+K for search, Q for quick add)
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

  return (
    <WorkspaceContext.Provider
      value={{
        profile,
        team,
        settings,
        members,
        projects,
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
