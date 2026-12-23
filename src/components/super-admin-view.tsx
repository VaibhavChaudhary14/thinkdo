"use client";

import * as React from "react";
import {
  ArrowRightLeft,
  Building2,
  Copy,
  Crown,
  KeyRound,
  MessageCircle,
  RefreshCw,
  Trash2,
  UserCheck,
  UserMinus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/workspace-provider";
import { Badge, Button, Card, Input, Modal, Select } from "@/components/ui/primitives";
import { cn, generateTempPassword } from "@/lib/utils";
import type { UserRole } from "@/types/database";

interface AdminTeam {
  id: string;
  name: string;
  slug: string;
  created_at: string;
}

interface AdminUser {
  id: string;
  team_id: string;
  username: string;
  full_name: string;
  designation: string;
  role: UserRole;
  is_active: boolean;
  is_super_admin: boolean;
  telegram_chat_id: string | null;
  telegram_username: string | null;
  last_login_at: string | null;
  created_at: string;
}

export function SuperAdminView() {
  const supabase = React.useMemo(() => createClient(), []);
  const { profile, triggerRefresh } = useWorkspace();

  const [loading, setLoading] = React.useState(true);
  const [teams, setTeams] = React.useState<AdminTeam[]>([]);
  const [users, setUsers] = React.useState<AdminUser[]>([]);
  const [projects, setProjects] = React.useState<Array<{ id: string; team_id: string; name: string; status: string }>>([]);
  const [tasks, setTasks] = React.useState<Array<{ id: string; team_id: string; status: string }>>([]);

  const [renameTarget, setRenameTarget] = React.useState<AdminTeam | null>(null);
  const [renameValue, setRenameValue] = React.useState("");
  const [moveTarget, setMoveTarget] = React.useState<AdminUser | null>(null);
  const [moveTeamId, setMoveTeamId] = React.useState("");
  const [moveRole, setMoveRole] = React.useState<UserRole>("team_member");
  const [resetTarget, setResetTarget] = React.useState<AdminUser | null>(null);
  const [resetPw, setResetPw] = React.useState(() => generateTempPassword());
  const [busy, setBusy] = React.useState(false);

  const callSuperAdmin = React.useCallback(
    async (payload: Record<string, unknown>) => {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Missing session.");
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/super-admin`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        }
      );
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: string };
      if (!res.ok) throw new Error(data.error || "Request failed.");
      return data;
    },
    [supabase]
  );

  const loadOverview = React.useCallback(async () => {
    setLoading(true);
    try {
      const data = await callSuperAdmin({ action: "overview" });
      setTeams((data.teams ?? []) as AdminTeam[]);
      setUsers((data.users ?? []) as AdminUser[]);
      setProjects((data.projects ?? []) as Array<{ id: string; team_id: string; name: string; status: string }>);
      setTasks((data.tasks ?? []) as Array<{ id: string; team_id: string; status: string }>);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load Super Admin overview.");
    } finally {
      setLoading(false);
    }
  }, [callSuperAdmin]);

  React.useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const teamMap = React.useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  const handleRenameWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    setBusy(true);
    try {
      await callSuperAdmin({
        action: "rename_workspace",
        team_id: renameTarget.id,
        name: renameValue.trim(),
      });
      toast.success("Workspace renamed.");
      setRenameTarget(null);
      await loadOverview();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Rename failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteWorkspace = async (team: AdminTeam) => {
    if (!window.confirm(`Delete empty workspace "${team.name}" (${team.slug})?`)) return;
    try {
      await callSuperAdmin({ action: "delete_workspace", team_id: team.id });
      toast.success(`Deleted workspace "${team.name}".`);
      await loadOverview();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed.");
    }
  };

  const handleMoveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveTarget || !moveTeamId) return;
    setBusy(true);
    try {
      await callSuperAdmin({
        action: "move_user",
        user_id: moveTarget.id,
        team_id: moveTeamId,
        role: moveRole,
      });
      toast.success(`Moved ${moveTarget.full_name} to ${teamMap.get(moveTeamId)?.name || "workspace"}.`);
      setMoveTarget(null);
      await loadOverview();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Move failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleRoleChange = async (u: AdminUser, role: UserRole) => {
    try {
      await callSuperAdmin({ action: "set_role", user_id: u.id, role });
      toast.success(`Updated role for ${u.full_name}.`);
      await loadOverview();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Role update failed.");
    }
  };

  const handleToggleActive = async (u: AdminUser) => {
    const next = !u.is_active;
    if (!window.confirm(`${next ? "Reactivate" : "Deactivate"} ${u.full_name}?`)) return;
    try {
      await callSuperAdmin({ action: "set_active", user_id: u.id, is_active: next });
      toast.success(`${u.full_name} is now ${next ? "active" : "inactive"}.`);
      await loadOverview();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Status update failed.");
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setBusy(true);
    try {
      await callSuperAdmin({
        action: "reset_password",
        user_id: resetTarget.id,
        new_password: resetPw,
      });
      void navigator.clipboard.writeText(
        `Thinkdo Login\nUsername: ${resetTarget.username}\nPassword: ${resetPw}`
      );
      toast.success(`Password reset & copied for @${resetTarget.username}.`);
      setResetTarget(null);
      setResetPw(generateTempPassword());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Reset failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--accent-text)]">
            <Crown className="h-3.5 w-3.5" />
            Platform Control
          </div>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-[var(--text)]">
            Super Admin Console
          </h1>
          <p className="text-sm text-[var(--text-subtle)]">
            Manage all workspaces, users, roles, transfers, and passwords across Thinkdo.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => void loadOverview()}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {/* Platform KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Workspaces", value: teams.length, icon: Building2 },
          { label: "Total Users", value: users.length, icon: Users },
          { label: "Total Projects", value: projects.length, icon: Building2 },
          { label: "Total Tasks", value: tasks.length, icon: Users },
        ].map((k) => {
          const Icon = k.icon;
          return (
            <Card key={k.label} className="p-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-subtle)]">
                <span>{k.label}</span>
                <Icon className="h-3.5 w-3.5 text-[var(--accent-text)]" />
              </div>
              <div className="mt-2 font-display text-3xl font-semibold text-[var(--text)] tabular-nums">
                {loading ? "—" : k.value}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Workspaces Table */}
      <Card className="overflow-hidden">
        <div className="border-b border-[var(--border)] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[var(--text)]">
            All Workspaces ({teams.length})
          </h2>
          <p className="text-xs text-[var(--text-subtle)]">
            Move users out of accidental workspaces before deleting them.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[640px]">
            <thead className="bg-[var(--surface-muted)]/60 text-[var(--text-subtle)]">
              <tr>
                <th className="px-5 py-2.5 font-semibold">Workspace</th>
                <th className="px-4 py-2.5 font-semibold">Invite Code</th>
                <th className="px-4 py-2.5 font-semibold text-right">Users</th>
                <th className="px-4 py-2.5 font-semibold text-right">Projects</th>
                <th className="px-4 py-2.5 font-semibold text-right">Tasks</th>
                <th className="px-5 py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {teams.map((t) => {
                const uCount = users.filter((u) => u.team_id === t.id).length;
                const pCount = projects.filter((p) => p.team_id === t.id).length;
                const tCount = tasks.filter((tk) => tk.team_id === t.id).length;
                return (
                  <tr key={t.id} className="hover:bg-[var(--surface-hover)]/50">
                    <td className="px-5 py-3 font-semibold text-[var(--text)]">
                      {t.name}
                      {t.id === profile.team_id ? (
                        <Badge className="ml-2 bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent)]/30">
                          Current
                        </Badge>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => {
                          void navigator.clipboard.writeText(t.slug);
                          toast.success(`Copied ${t.slug}`);
                        }}
                        className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 font-mono text-[11px] hover:border-[var(--border-strong)] cursor-pointer"
                      >
                        {t.slug}
                        <Copy className="h-3 w-3 text-[var(--text-subtle)]" />
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{uCount}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{pCount}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{tCount}</td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setRenameTarget(t);
                            setRenameValue(t.name);
                          }}
                        >
                          Rename
                        </Button>
                        {t.id !== profile.team_id ? (
                          <Button
                            size="icon"
                            variant="ghost"
                            disabled={uCount > 0}
                            title={uCount > 0 ? "Move all users out first" : "Delete empty workspace"}
                            onClick={() => void handleDeleteWorkspace(t)}
                            className="hover:text-[var(--danger)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* All Users Table */}
      <Card className="overflow-hidden">
        <div className="border-b border-[var(--border)] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[var(--text)]">
            All Users ({users.length})
          </h2>
          <p className="text-xs text-[var(--text-subtle)]">
            Cross-workspace account management, transfers, and password resets.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[760px]">
            <thead className="bg-[var(--surface-muted)]/60 text-[var(--text-subtle)]">
              <tr>
                <th className="px-5 py-2.5 font-semibold">User</th>
                <th className="px-4 py-2.5 font-semibold">Workspace</th>
                <th className="px-4 py-2.5 font-semibold">Role</th>
                <th className="px-4 py-2.5 font-semibold">Telegram</th>
                <th className="px-5 py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {users.map((u) => {
                const ws = teamMap.get(u.team_id);
                return (
                  <tr
                    key={u.id}
                    className={cn("hover:bg-[var(--surface-hover)]/50", !u.is_active ? "opacity-60" : "")}
                  >
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-1.5 font-semibold text-[var(--text)]">
                        {u.full_name}
                        {u.is_super_admin ? (
                          <Badge className="bg-[#67343A] text-[#EDE2CF] border-transparent">
                            <Crown className="h-2.5 w-2.5" /> Super Admin
                          </Badge>
                        ) : null}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--text-subtle)]">
                        @{u.username}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-[var(--text)]">{ws?.name || "—"}</div>
                      <div className="font-mono text-[10px] text-[var(--text-subtle)]">
                        {ws?.slug}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Select
                        value={u.role}
                        disabled={u.id === profile.id}
                        onChange={(e) => void handleRoleChange(u, e.target.value as UserRole)}
                        className="h-7 w-36 text-xs"
                      >
                        <option value="admin">Admin</option>
                        <option value="project_manager">Project Manager</option>
                        <option value="team_member">Team Member</option>
                      </Select>
                    </td>
                    <td className="px-4 py-3">
                      {u.telegram_chat_id ? (
                        <span className="inline-flex items-center gap-1 text-[#3E5C45] dark:text-[#A3C2A8]">
                          <MessageCircle className="h-3 w-3" />
                          {u.telegram_username ? `@${u.telegram_username}` : "Linked"}
                        </span>
                      ) : (
                        <span className="text-[var(--text-subtle)]">Not linked</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setMoveTarget(u);
                            setMoveTeamId(teams.find((t) => t.id !== u.team_id)?.id || u.team_id);
                            setMoveRole(u.role === "admin" && !u.is_super_admin ? "team_member" : u.role);
                          }}
                        >
                          <ArrowRightLeft className="h-3 w-3" />
                          Move
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setResetTarget(u);
                            setResetPw(generateTempPassword());
                          }}
                        >
                          <KeyRound className="h-3 w-3" />
                        </Button>
                        {u.id !== profile.id ? (
                          <Button
                            size="icon"
                            variant="ghost"
                            title={u.is_active ? "Deactivate" : "Activate"}
                            onClick={() => void handleToggleActive(u)}
                          >
                            {u.is_active ? (
                              <UserMinus className="h-3.5 w-3.5 text-[var(--danger)]" />
                            ) : (
                              <UserCheck className="h-3.5 w-3.5 text-[#3E5C45] dark:text-[#A3C2A8]" />
                            )}
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Rename Workspace Modal */}
      <Modal
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title="Rename Workspace"
      >
        <form onSubmit={handleRenameWorkspace} className="space-y-4">
          <Input
            required
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            placeholder="Workspace name"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setRenameTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              Save Name
            </Button>
          </div>
        </form>
      </Modal>

      {/* Move User Modal */}
      <Modal
        open={Boolean(moveTarget)}
        onClose={() => setMoveTarget(null)}
        title={`Move ${moveTarget?.full_name || ""}`}
        description="Transfer this account into another workspace and set their role there."
      >
        <form onSubmit={handleMoveUser} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Target Workspace
            </label>
            <Select value={moveTeamId} onChange={(e) => setMoveTeamId(e.target.value)}>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.slug})
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Role in Target Workspace
            </label>
            <Select value={moveRole} onChange={(e) => setMoveRole(e.target.value as UserRole)}>
              <option value="team_member">Team Member</option>
              <option value="project_manager">Project Manager</option>
              <option value="admin">Admin</option>
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setMoveTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              Move User
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={`Reset Password — ${resetTarget?.full_name || ""}`}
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
            <Button type="button" variant="outline" onClick={() => setResetPw(generateTempPassword())}>
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setResetTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              Update & Copy
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
