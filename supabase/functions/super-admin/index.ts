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
      const [tRes, uRes, pRes, tkRes] = await Promise.all([
        admin.from("teams").select("id, name, slug, created_at").order("created_at"),
        admin
          .from("users")
          .select(
            "id, team_id, username, full_name, designation, role, is_active, is_super_admin, telegram_chat_id, telegram_username, last_login_at, created_at"
          )
          .order("created_at"),
        admin.from("projects").select("id, team_id, name, status"),
        admin.from("tasks").select("id, team_id, status"),
      ]);
      return json(200, {
        ok: true,
        teams: tRes.data ?? [],
        users: uRes.data ?? [],
        projects: pRes.data ?? [],
        tasks: tkRes.data ?? [],
      });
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
