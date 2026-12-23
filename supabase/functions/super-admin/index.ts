import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (status: number, payload: Record<string, unknown>) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const VALID_ROLES = new Set(["admin", "project_manager", "team_member"]);

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36) || "workspace"
  );
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const tok = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!tok) return json(401, { error: "Missing token" });

  const admin = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false, autoRefreshToken: false } }
  );

  const { data: ud, error: ue } = await admin.auth.getUser(tok);
  if (ue || !ud?.user) return json(401, { error: "Invalid session" });

  const callerId = ud.user.id;
  const { data: caller } = await admin
    .from("users")
    .select("id, team_id, is_active, is_super_admin")
    .eq("id", callerId)
    .maybeSingle();

  if (!caller || !caller.is_active || !caller.is_super_admin) {
    return json(403, { error: "Super Admin privileges required." });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Invalid JSON" });
  }

  const action = String(body.action ?? "overview");

  try {
    if (action === "overview") {
      const [tRes, uRes, pRes, tkRes, mRes] = await Promise.all([
        admin.from("teams").select("id, name, slug, created_at").order("created_at"),
        admin
          .from("users")
          .select(
            "id, team_id, username, full_name, designation, role, is_active, is_super_admin, telegram_chat_id, telegram_username, last_login_at, created_at"
          )
          .order("created_at"),
        admin.from("projects").select("id, team_id, name, status"),
        admin.from("tasks").select("id, team_id, status"),
        admin.from("team_memberships").select("id, user_id, team_id, role, created_at").order("created_at"),
      ]);
      return json(200, {
        ok: true,
        teams: tRes.data ?? [],
        users: uRes.data ?? [],
        projects: pRes.data ?? [],
        tasks: tkRes.data ?? [],
        memberships: mRes.data ?? [],
      });
    }

    if (action === "create_workspace") {
      const name = String(body.name ?? "").trim();
      const description = String(body.description ?? "").trim() || "Private collaborative workspace";
      if (name.length < 2 || name.length > 120) {
        return json(400, { error: "Workspace name must be 2-120 characters." });
      }
      const slug = `${slugify(name)}-${crypto.randomUUID().slice(0, 4)}`;
      const { data: team, error: teamErr } = await admin
        .from("teams")
        .insert({ name, slug, description })
        .select("id, name, slug, created_at")
        .single();
      if (teamErr || !team) {
        return json(500, { error: teamErr?.message ?? "Failed to create workspace." });
      }
      await admin.from("workspace_settings").insert({
        team_id: team.id,
        workspace_name: name,
        app_url: "https://thinkdoo.vercel.app",
        timezone: "Asia/Kolkata",
        allow_member_project_creation: false,
        allow_member_reassign: true,
        telegram_enabled: true,
        whatsapp_enabled: false,
        whatsapp_reminder_hours_before: 24,
        whatsapp_default_country_code: "+91",
      });
      await admin.from("team_memberships").upsert(
        { user_id: callerId, team_id: team.id, role: "admin" },
        { onConflict: "user_id,team_id" }
      );
      return json(201, { ok: true, team });
    }

    if (action === "add_membership") {
      const userId = String(body.user_id ?? "");
      const teamId = String(body.team_id ?? "");
      const role = String(body.role ?? "team_member");
      if (!userId || !teamId || !VALID_ROLES.has(role)) return json(400, { error: "Invalid input" });
      const { data: team } = await admin.from("teams").select("id").eq("id", teamId).maybeSingle();
      if (!team) return json(404, { error: "Target workspace not found." });
      const { data: target } = await admin.from("users").select("id").eq("id", userId).maybeSingle();
      if (!target) return json(404, { error: "User not found." });
      const { error: memErr } = await admin.from("team_memberships").upsert(
        { user_id: userId, team_id: teamId, role },
        { onConflict: "user_id,team_id" }
      );
      if (memErr) return json(500, { error: memErr.message });
      return json(200, { ok: true });
    }

    if (action === "remove_membership") {
      const userId = String(body.user_id ?? "");
      const teamId = String(body.team_id ?? "");
      if (!userId || !teamId) return json(400, { error: "user_id and team_id required" });
      const { data: target } = await admin
        .from("users")
        .select("id, team_id")
        .eq("id", userId)
        .maybeSingle();
      if (!target) return json(404, { error: "User not found." });
      if (target.team_id === teamId) {
        return json(400, { error: "Cannot remove a user's currently active workspace. Switch or move them first." });
      }
      await admin.from("team_memberships").delete().eq("user_id", userId).eq("team_id", teamId);
      return json(200, { ok: true });
    }

    if (action === "move_user") {
      const userId = String(body.user_id ?? "");
      const teamId = String(body.team_id ?? "");
      const role = String(body.role ?? "team_member");
      if (!userId || !teamId || !VALID_ROLES.has(role)) return json(400, { error: "Invalid input" });
      const { data: team } = await admin.from("teams").select("id").eq("id", teamId).maybeSingle();
      if (!team) return json(404, { error: "Target workspace not found." });
      const { data: target } = await admin
        .from("users")
        .select("id, is_super_admin")
        .eq("id", userId)
        .maybeSingle();
      if (!target) return json(404, { error: "User not found." });
      await admin.from("users").update({ team_id: teamId, role }).eq("id", userId);
      await admin.from("team_memberships").upsert(
        { user_id: userId, team_id: teamId, role },
        { onConflict: "user_id,team_id" }
      );
      await admin.from("notification_preferences").update({ team_id: teamId }).eq("user_id", userId);
      await admin.auth.admin.updateUserById(userId, {
        app_metadata: { team_id: teamId, role, is_super_admin: Boolean(target.is_super_admin) },
      });
      return json(200, { ok: true });
    }

    if (action === "set_role") {
      const userId = String(body.user_id ?? "");
      const role = String(body.role ?? "");
      if (!userId || !VALID_ROLES.has(role)) return json(400, { error: "Invalid input" });
      const { data: target } = await admin
        .from("users")
        .select("id, team_id, is_super_admin")
        .eq("id", userId)
        .maybeSingle();
      if (!target) return json(404, { error: "User not found." });
      if (userId === callerId && role !== "admin") {
        return json(400, { error: "Keep admin role on your own Super Admin account." });
      }
      await admin.from("users").update({ role }).eq("id", userId);
      await admin.from("team_memberships").upsert(
        { user_id: userId, team_id: target.team_id, role },
        { onConflict: "user_id,team_id" }
      );
      await admin.auth.admin.updateUserById(userId, {
        app_metadata: { team_id: target.team_id, role, is_super_admin: Boolean(target.is_super_admin) },
      });
      return json(200, { ok: true });
    }

    if (action === "set_active") {
      const userId = String(body.user_id ?? "");
      const isActive = Boolean(body.is_active);
      if (userId === callerId && !isActive) {
        return json(400, { error: "Cannot deactivate your own Super Admin account." });
      }
      await admin.from("users").update({ is_active: isActive }).eq("id", userId);
      await admin.auth.admin.updateUserById(userId, {
        ban_duration: isActive ? "none" : "876600h",
      });
      return json(200, { ok: true });
    }

    if (action === "reset_password") {
      const userId = String(body.user_id ?? "");
      const newPassword = String(body.new_password ?? "");
      if (!userId || newPassword.length < 8) {
        return json(400, { error: "Password must be at least 8 characters." });
      }
      const { error: pwErr } = await admin.auth.admin.updateUserById(userId, { password: newPassword });
      if (pwErr) return json(400, { error: pwErr.message });
      await admin.from("users").update({ must_change_password: true }).eq("id", userId);
      return json(200, { ok: true });
    }

    if (action === "rename_workspace") {
      const teamId = String(body.team_id ?? "");
      const name = String(body.name ?? "").trim();
      if (!teamId || name.length < 2) return json(400, { error: "Workspace name min 2 characters." });
      await admin.from("teams").update({ name }).eq("id", teamId);
      await admin.from("workspace_settings").update({ workspace_name: name }).eq("team_id", teamId);
      return json(200, { ok: true });
    }

    if (action === "delete_workspace") {
      const teamId = String(body.team_id ?? "");
      if (!teamId) return json(400, { error: "team_id required" });
      if (teamId === caller.team_id) {
        return json(400, { error: "Cannot delete your own active workspace." });
      }
      const { count } = await admin
        .from("users")
        .select("id", { count: "exact", head: true })
        .eq("team_id", teamId);
      if ((count ?? 0) > 0) {
        return json(409, { error: "Move or remove all users from this workspace before deleting it." });
      }
      await admin.from("teams").delete().eq("id", teamId);
      return json(200, { ok: true });
    }

    return json(400, { error: "Unknown action" });
  } catch (err) {
    return json(500, { error: err instanceof Error ? err.message : "Internal error" });
  }
});
