"use client";

import * as React from "react";
import {
  Copy,
  KeyRound,
  MessageCircle,
  Plus,
  RefreshCw,
  Shield,
  UserCheck,
  UserMinus,
} from "lucide-react";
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
} from "@/components/ui/primitives";
import {
  cn,
  generateTempPassword,
  isDateOverdue,
  ROLE_META,
} from "@/lib/utils";
import type { Task, UserProfile, UserRole } from "@/types/database";

export function TeamView() {
  const supabase = React.useMemo(() => createClient(), []);
  const { profile, team, members, projects, dataVersion, triggerRefresh } = useWorkspace();
  const isAdmin = profile.role === "admin";

  const [tasks, setTasks] = React.useState<Task[]>([]);
  const [assignees, setAssignees] = React.useState<Array<{ task_id: string; user_id: string }>>([]);
  const [projMembers, setProjMembers] = React.useState<Array<{ project_id: string; user_id: string }>>([]);

  // Admin modals
  const [createOpen, setCreateOpen] = React.useState(false);
  const [newUsername, setNewUsername] = React.useState("");
  const [newName, setNewName] = React.useState("");
  const [newDesignation, setNewDesignation] = React.useState("Team Member");
  const [newPhone, setNewPhone] = React.useState("");
  const [newRole, setNewRole] = React.useState<UserRole>("team_member");
  const [newPassword, setNewPassword] = React.useState(() => generateTempPassword());
  const [busy, setBusy] = React.useState(false);
  const [createdCreds, setCreatedCreds] = React.useState<{ username: string; password: string } | null>(null);

  const [resetTarget, setResetTarget] = React.useState<UserProfile | null>(null);
  const [resetPw, setResetPw] = React.useState(() => generateTempPassword());

  React.useEffect(() => {
    Promise.all([
      supabase.from("tasks").select("id, status, due_date, project_id"),
      supabase.from("task_assignees").select("task_id, user_id").eq("team_id", profile.team_id),
      supabase.from("project_members").select("project_id, user_id").eq("team_id", profile.team_id),
    ]).then(([tRes, aRes, pmRes]) => {
      setTasks((tRes.data ?? []) as Task[]);
      setAssignees((aRes.data ?? []) as Array<{ task_id: string; user_id: string }>);
      setProjMembers((pmRes.data ?? []) as Array<{ project_id: string; user_id: string }>);
    });
  }, [supabase, profile.team_id, dataVersion]);

  const callAdminFunction = async (payload: Record<string, unknown>) => {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) throw new Error("Missing session token.");

    const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/admin-users`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; ok?: boolean };
    if (!res.ok) throw new Error(data.error || "Action failed.");
    return data;
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await callAdminFunction({
        action: "create_user",
        username: newUsername.trim().toLowerCase(),
        password: newPassword,
        full_name: newName.trim(),
        designation: newDesignation.trim(),
        whatsapp_number: newPhone.trim(),
        role: newRole,
        must_change_password: true,
      });
      setCreatedCreds({ username: newUsername.trim().toLowerCase(), password: newPassword });
      toast.success(`Account created for @${newUsername.trim().toLowerCase()}.`);
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create account.");
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setBusy(true);
    try {
      await callAdminFunction({
        action: "reset_password",
        user_id: resetTarget.id,
        new_password: resetPw,
        must_change_password: true,
      });
      toast.success(`Password reset for ${resetTarget.full_name}.`);
      setResetTarget(null);
      setResetPw(generateTempPassword());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Reset failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (m: UserProfile) => {
    const next = !m.is_active;
    if (!window.confirm(`${next ? "Reactivate" : "Deactivate"} ${m.full_name}?`)) return;
    try {
      await callAdminFunction({
        action: "set_active",
        user_id: m.id,
        is_active: next,
      });
      toast.success(`${m.full_name} is now ${next ? "active" : "inactive"}.`);
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed.");
    }
  };

  const handleRoleChange = async (m: UserProfile, role: UserRole) => {
    try {
      await callAdminFunction({ action: "update_member", user_id: m.id, role });
      toast.success(`Updated role for ${m.full_name}.`);
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Role update failed.");
    }
  };

  const taskMap = React.useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  const getStats = (userId: string) => {
    const userTaskIds = assignees.filter((a) => a.user_id === userId).map((a) => a.task_id);
    const userTasks = userTaskIds
      .map((id) => taskMap.get(id))
      .filter((t): t is Task => Boolean(t));
    const total = userTasks.length;
    const completed = userTasks.filter((t) => t.status === "completed").length;
    const pending = total - completed;
    const overdue = userTasks.filter((t) => isDateOverdue(t.due_date, t.status)).length;
    const activeProjIds = new Set([
      ...projMembers.filter((pm) => pm.user_id === userId).map((pm) => pm.project_id),
      ...userTasks.map((t) => t.project_id),
    ]);
    const activeProjCount = Array.from(activeProjIds).filter((pid) => {
      const p = projects.find((pr) => pr.id === pid);
      return p && p.status !== "archived";
    }).length;
    return { total, completed, pending, overdue, activeProjCount };
  };

  const maxPending = Math.max(
    1,
    ...members.map((m) => getStats(m.id).pending)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--text)]">
            Team & Workload
          </h1>
          <p className="text-sm text-[var(--text-subtle)]">
            Coordinate assignments transparently across {members.filter((m) => m.is_active).length} active team members.
          </p>
        </div>
        {isAdmin ? (
          <Button
            onClick={() => {
              setCreatedCreds(null);
              setNewUsername("");
              setNewName("");
              setNewPhone("");
              setNewPassword(generateTempPassword());
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Add Team Member
          </Button>
        ) : null}
      </div>

      {/* Workspace Invite Code banner */}
      <Card className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[var(--accent-soft)]/50 border-[var(--accent)]/25">
        <div className="text-xs text-[var(--text-muted)]">
          Teammates can create their own account on <span className="font-medium text-[var(--text)]">/login</span> and join{" "}
          <span className="font-semibold text-[var(--text)]">{team.name}</span> using invite code{" "}
          <code className="rounded bg-[var(--surface)] border border-[var(--border)] px-1.5 py-0.5 font-mono font-semibold text-[var(--text)]">
            {team.slug}
          </code>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            void navigator.clipboard.writeText(team.slug);
            toast.success("Workspace invite code copied.");
          }}
        >
          <Copy className="h-3.5 w-3.5" />
          Copy Code
        </Button>
      </Card>

      {/* Workload Summary */}
      <Card className="p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text)]">
            Current Workload Balance
          </h2>
          <span className="text-xs text-[var(--text-subtle)]">Open assigned tasks</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {members
            .filter((m) => m.is_active)
            .map((m) => {
              const s = getStats(m.id);
              const pct = Math.round((s.pending / maxPending) * 100);
              return (
                <div key={m.id} className="flex items-center gap-3">
                  <Avatar user={m} size="sm" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[var(--text)] truncate">
                        {m.full_name}
                      </span>
                      <span className="text-[var(--text-subtle)] tabular-nums shrink-0">
                        {s.pending} open {s.overdue > 0 ? `(${s.overdue} overdue)` : ""}
                      </span>
                    </div>
                    <ProgressBar
                      value={pct}
                      color={s.overdue > 0 ? "#dc2626" : "var(--accent)"}
                    />
                  </div>
                </div>
              );
            })}
        </div>
      </Card>

      {/* Member Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {members.map((m) => {
          const s = getStats(m.id);
          return (
            <Card
              key={m.id}
              className={cn("p-5 space-y-4", !m.is_active ? "opacity-65" : "")}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar user={m} size="md" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3 className="truncate text-sm font-semibold text-[var(--text)]">
                        {m.full_name}
                      </h3>
                      {!m.is_active ? (
                        <Badge className="bg-zinc-100 text-zinc-600 border-zinc-200 dark:bg-zinc-700/30 dark:text-zinc-300">
                          Inactive
                        </Badge>
                      ) : null}
                    </div>
                    <div className="truncate text-xs text-[var(--text-muted)]">
                      {m.designation}
                    </div>
                    <div className="truncate text-[11px] font-mono text-[var(--text-subtle)]">
                      @{m.username}
                    </div>
                  </div>
                </div>
                <Badge className={ROLE_META[m.role].badgeClass}>
                  {ROLE_META[m.role].label}
                </Badge>
              </div>

              <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                <MessageCircle className="h-3.5 w-3.5 text-sky-500 shrink-0" />
                <span className="truncate">
                  {m.telegram_chat_id
                    ? m.telegram_username
                      ? `Telegram linked (@${m.telegram_username})`
                      : "Telegram linked"
                    : "Telegram not linked"}
                </span>
              </div>

              <div className="grid grid-cols-4 gap-2 rounded-lg bg-[var(--bg)] p-2.5 text-center border border-[var(--border)]">
                <div>
                  <div className="text-sm font-semibold tabular-nums">{s.activeProjCount}</div>
                  <div className="text-[10px] text-[var(--text-subtle)]">Projects</div>
                </div>
                <div>
                  <div className="text-sm font-semibold tabular-nums">{s.total}</div>
                  <div className="text-[10px] text-[var(--text-subtle)]">Total</div>
                </div>
                <div>
                  <div className="text-sm font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {s.completed}
                  </div>
                  <div className="text-[10px] text-[var(--text-subtle)]">Done</div>
                </div>
                <div>
                  <div
                    className={cn(
                      "text-sm font-semibold tabular-nums",
                      s.overdue > 0 ? "text-red-600 dark:text-red-400" : ""
                    )}
                  >
                    {s.overdue}
                  </div>
                  <div className="text-[10px] text-[var(--text-subtle)]">Overdue</div>
                </div>
              </div>

              {isAdmin ? (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]">
                  <Select
                    value={m.role}
                    onChange={(e) => void handleRoleChange(m, e.target.value as UserRole)}
                    disabled={m.id === profile.id}
                    className="h-7 flex-1 min-w-28 text-xs"
                  >
                    <option value="admin">Admin</option>
                    <option value="project_manager">Project Manager</option>
                    <option value="team_member">Team Member</option>
                  </Select>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setResetTarget(m);
                      setResetPw(generateTempPassword());
                    }}
                    title="Reset password"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Reset
                  </Button>
                  {m.id !== profile.id ? (
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => void handleToggleActive(m)}
                      title={m.is_active ? "Deactivate account" : "Activate account"}
                    >
                      {m.is_active ? (
                        <UserMinus className="h-3.5 w-3.5 text-red-500" />
                      ) : (
                        <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                      )}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </Card>
          );
        })}
      </div>

      {/* Create Member Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Team Member Account"
        description="Assign an individual username, initial password, role, and WhatsApp number."
      >
        {createdCreds ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200 space-y-2">
              <div className="flex items-center gap-2 font-semibold">
                <Shield className="h-4 w-4" />
                Account Created — Share Credentials Securely
              </div>
              <p className="text-xs">
                Username: <code className="font-mono font-semibold">{createdCreds.username}</code>
              </p>
              <p className="text-xs">
                Initial Password:{" "}
                <code className="font-mono font-semibold">{createdCreds.password}</code>
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(
                    `Thinkdo Login\nUsername: ${createdCreds.username}\nPassword: ${createdCreds.password}`
                  );
                  toast.success("Copied login details.");
                }}
              >
                <Copy className="h-3.5 w-3.5" />
                Copy Credentials
              </Button>
              <Button onClick={() => setCreateOpen(false)}>Done</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreateUser} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                  Full Name
                </label>
                <Input
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g., Vikram Singh"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                  Username
                </label>
                <Input
                  required
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value.toLowerCase())}
                  placeholder="e.g., vikram"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                  Designation
                </label>
                <Input
                  value={newDesignation}
                  onChange={(e) => setNewDesignation(e.target.value)}
                  placeholder="e.g., Product Designer"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                  Team Role
                </label>
                <Select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                >
                  <option value="team_member">Team Member</option>
                  <option value="project_manager">Project Manager</option>
                  <option value="admin">Admin</option>
                </Select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                WhatsApp Number (E.164 format)
              </label>
              <Input
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="+919876543210"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                Initial Password
              </label>
              <div className="flex gap-2">
                <Input
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setNewPassword(generateTempPassword())}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Generate
                </Button>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Creating..." : "Create Account"}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={`Reset Password — ${resetTarget?.full_name || ""}`}
        description="Set a new temporary password for this team member."
      >
        <form onSubmit={handleResetPassword} className="space-y-4">
          <div className="flex gap-2">
            <Input
              required
              minLength={8}
              value={resetPw}
              onChange={(e) => setResetPw(e.target.value)}
              className="font-mono text-xs"
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => setResetPw(generateTempPassword())}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Generate
            </Button>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setResetTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Resetting..." : "Update Password"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
