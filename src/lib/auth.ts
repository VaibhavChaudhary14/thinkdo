import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Team, UserProfile, WorkspaceSettings } from "@/types/database";

export interface SessionContext {
  userId: string;
  profile: UserProfile;
  team: Team;
  settings: WorkspaceSettings;
  accessToken: string;
}

export const getOptionalSession = cache(async (): Promise<SessionContext | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const [{ data: profile }, { data: sessionData }] = await Promise.all([
    supabase.from("users").select("*").eq("id", user.id).maybeSingle(),
    supabase.auth.getSession(),
  ]);

  if (!profile || !profile.is_active) return null;

  const [{ data: team }, { data: settings }] = await Promise.all([
    supabase.from("teams").select("*").eq("id", profile.team_id).single(),
    supabase.from("workspace_settings").select("*").eq("team_id", profile.team_id).single(),
  ]);

  if (!team || !settings) return null;

  return {
    userId: user.id,
    profile: profile as UserProfile,
    team: team as Team,
    settings: settings as WorkspaceSettings,
    accessToken: sessionData.session?.access_token ?? "",
  };
});

export async function requireSession(): Promise<SessionContext> {
  const ctx = await getOptionalSession();
  if (!ctx) {
    redirect("/login");
  }
  return ctx;
}
