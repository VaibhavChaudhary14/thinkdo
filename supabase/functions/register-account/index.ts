import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const INTERNAL_DOMAIN = "users.thinkdo.internal";
const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
const PHONE_RE = /^\+?[1-9][0-9]{7,15}$/;

function json(status: number, payload: Record<string, unknown>) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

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
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });

  const admin = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false, autoRefreshToken: false } }
  );

  if (req.method === "GET") {
    const token = (new URL(req.url).searchParams.get("invite") ?? "").trim();
    if (!token) return json(400, { valid: false, error: "Missing invite token." });

    const { data: inv } = await admin
      .from("workspace_invites")
      .select("id, team_id, role, max_uses, uses_count, expires_at, is_active, teams(name)")
      .eq("token", token)
      .maybeSingle();

    if (!inv || !inv.is_active) return json(404, { valid: false, error: "This invite link is invalid or revoked." });
    if (inv.expires_at && new Date(inv.expires_at) < new Date()) return json(410, { valid: false, error: "This invite link has expired." });
    if (inv.max_uses !== null && inv.uses_count >= inv.max_uses) return json(410, { valid: false, error: "This invite link reached its usage limit." });

    const tRel = inv.teams as { name?: string } | Array<{ name?: string }> | null;
    const wsName = Array.isArray(tRel) ? tRel[0]?.name : tRel?.name;
    return json(200, { valid: true, workspace_name: wsName ?? "Thinkdo", role: inv.role });
  }

  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Invalid JSON" });
  }

  const username = String(body.username ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const fullName = String(body.full_name ?? "").trim();
  const workspaceName = String(body.workspace_name ?? "").trim();
  const inviteToken = String(body.invite_token ?? "").trim();
  const rawPhone = String(body.whatsapp_number ?? "").trim().replace(/[\s\-()]/g, "");
  const whatsappNumber = rawPhone ? (rawPhone.startsWith("+") ? rawPhone : `+${rawPhone}`) : null;

  if (!USERNAME_RE.test(username)) {
    return json(400, { error: "Username must be 3-32 characters (lowercase letters, numbers, dot, underscore, hyphen)." });
  }
  if (password.length < 8) return json(400, { error: "Password must be at least 8 characters." });
  if (!fullName || fullName.length > 120) return json(400, { error: "Full name is required." });
  if (whatsappNumber && !PHONE_RE.test(whatsappNumber)) {
    return json(400, { error: "Enter a valid phone number with country code." });
  }

  const { data: existing } = await admin.from("users").select("id").eq("username", username).maybeSingle();
  if (existing) return json(409, { error: "That username is already taken." });

  let teamId = "";
  let role: "admin" | "project_manager" | "team_member" = "admin";
  let createdTeam = false;
  let inviteRow: { id: string; uses_count: number } | null = null;

  if (inviteToken) {
    const { data: inv } = await admin
      .from("workspace_invites")
      .select("id, team_id, role, max_uses, uses_count, expires_at, is_active")
      .eq("token", inviteToken)
      .maybeSingle();

    if (!inv || !inv.is_active) return json(404, { error: "This invite link is invalid or revoked." });
    if (inv.expires_at && new Date(inv.expires_at) < new Date()) return json(410, { error: "This invite link has expired." });
    if (inv.max_uses !== null && inv.uses_count >= inv.max_uses) return json(410, { error: "This invite link reached its usage limit." });

    teamId = inv.team_id;
    role = inv.role;
    inviteRow = { id: inv.id, uses_count: inv.uses_count };
  } else {
    const finalName = workspaceName || `${fullName.split(/\s+/)[0]} Workspace`;
    const slug = `${slugify(finalName)}-${crypto.randomUUID().slice(0, 4)}`;
    const { data: team, error: teamErr } = await admin
      .from("teams")
      .insert({ name: finalName, slug, description: "Private collaborative workspace" })
      .select("id")
      .single();
    if (teamErr || !team) return json(500, { error: teamErr?.message ?? "Failed to create workspace." });
    teamId = team.id;
    role = "admin";
    createdTeam = true;

    await admin.from("workspace_settings").insert({
      team_id: teamId,
      workspace_name: finalName,
      app_url: "https://thinkdoo.vercel.app",
      timezone: "Asia/Kolkata",
      allow_member_project_creation: false,
      allow_member_reassign: true,
      telegram_enabled: true,
      whatsapp_enabled: false,
      whatsapp_reminder_hours_before: 24,
      whatsapp_default_country_code: "+91",
    });
  }

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: `${username}@${INTERNAL_DOMAIN}`,
    password,
    email_confirm: true,
    app_metadata: { team_id: teamId, role, is_super_admin: false },
    user_metadata: { full_name: fullName, username },
  });

  if (createErr || !created?.user) {
    if (createdTeam) await admin.from("teams").delete().eq("id", teamId);
    return json(400, { error: createErr?.message ?? "Could not create account." });
  }

  const userId = created.user.id;
  const { error: profileErr } = await admin.from("users").insert({
    id: userId,
    team_id: teamId,
    username,
    full_name: fullName,
    designation: role === "admin" ? "Workspace Admin" : role === "project_manager" ? "Project Manager" : "Team Member",
    whatsapp_number: whatsappNumber,
    whatsapp_opt_in: false,
    telegram_opt_in: true,
    role,
    is_active: true,
    is_super_admin: false,
    must_change_password: false,
  });

  if (profileErr) {
    await admin.auth.admin.deleteUser(userId);
    if (createdTeam) await admin.from("teams").delete().eq("id", teamId);
    return json(500, { error: profileErr.message });
  }

  await admin.from("team_memberships").upsert(
    { user_id: userId, team_id: teamId, role },
    { onConflict: "user_id,team_id" }
  );

  await admin.from("notification_preferences").insert({ user_id: userId, team_id: teamId });

  if (inviteRow) {
    await admin.from("workspace_invites").update({ uses_count: inviteRow.uses_count + 1 }).eq("id", inviteRow.id);
    await admin.from("activity_logs").insert({
      team_id: teamId,
      actor_id: userId,
      action: "created_user",
      entity_type: "user",
      entity_id: userId,
      new_value: `${fullName} joined via invite link`,
    });
  }

  return json(201, { ok: true, user_id: userId, team_id: teamId, role });
});
