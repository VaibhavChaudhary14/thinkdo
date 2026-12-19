import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { WorkspaceProvider } from "@/components/workspace-provider";
import { AppShell } from "@/components/app-shell";
import type { Project, UserProfile } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function AuthenticatedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireSession();
  const supabase = await createClient();

  const [{ data: members }, { data: projects }, { count: unreadCount }] =
    await Promise.all([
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
    ]);

  return (
    <WorkspaceProvider
      initialProfile={session.profile}
      initialTeam={session.team}
      initialSettings={session.settings}
      initialMembers={(members ?? []) as UserProfile[]}
      initialProjects={(projects ?? []) as Project[]}
      initialUnreadCount={unreadCount ?? 0}
    >
      <AppShell>{children}</AppShell>
    </WorkspaceProvider>
  );
}
