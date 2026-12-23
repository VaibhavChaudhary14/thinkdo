import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { WorkspaceProvider } from "@/components/workspace-provider";
import { AppShell } from "@/components/app-shell";
import type { Project, UserProfile, UserRole, WorkspaceOption } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function AuthenticatedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireSession();
  const supabase = await createClient();

  const [
    { data: members },
    { data: projects },
    { count: unreadCount },
    workspacesRes,
  ] = await Promise.all([
    supabase
      .from("users")
      .select("*")
      .eq("team_id", session.team.id)
      .order("full_name"),
    supabase
      .from("projects")
      .select("*")
      .eq("team_id", session.team.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", session.profile.id)
      .eq("is_read", false),
    session.profile.is_super_admin
      ? supabase.from("teams").select("id, name, slug").order("created_at")
      : supabase
          .from("team_memberships")
          .select("team_id, role, teams(id, name, slug)")
          .eq("user_id", session.profile.id)
          .order("created_at"),
  ]);

  let initialWorkspaces: WorkspaceOption[] = [];
  if (session.profile.is_super_admin) {
    initialWorkspaces = ((workspacesRes.data ?? []) as Array<{ id: string; name: string; slug: string }>).map(
      (t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        role: t.id === session.team.id ? session.profile.role : ("admin" as UserRole),
      })
    );
  } else {
    const rows = (workspacesRes.data ?? []) as Array<{
      team_id: string;
      role: UserRole;
      teams: { id: string; name: string; slug: string } | Array<{ id: string; name: string; slug: string }> | null;
    }>;
    initialWorkspaces = rows
      .map((r) => {
        const t = Array.isArray(r.teams) ? r.teams[0] : r.teams;
        if (!t) return null;
        return { id: t.id, name: t.name, slug: t.slug, role: r.role };
      })
      .filter((w): w is WorkspaceOption => Boolean(w));
  }

  if (!initialWorkspaces.some((w) => w.id === session.team.id)) {
    initialWorkspaces.unshift({
      id: session.team.id,
      name: session.team.name,
      slug: session.team.slug,
      role: session.profile.role,
    });
  }

  return (
    <WorkspaceProvider
      initialProfile={session.profile}
      initialTeam={session.team}
      initialSettings={session.settings}
      initialMembers={(members ?? []) as UserProfile[]}
      initialProjects={(projects ?? []) as Project[]}
      initialWorkspaces={initialWorkspaces}
      initialUnreadCount={unreadCount ?? 0}
    >
      <AppShell>{children}</AppShell>
    </WorkspaceProvider>
  );
}
