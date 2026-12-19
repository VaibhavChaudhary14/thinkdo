import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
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
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return json(500, { error: "Server configuration missing" });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Invalid JSON" });
  }

  const username = String(body.username ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const fullName = String(body.full_name ?? "").trim();
  const mode = String(body.workspace_mode ?? "create");
  const workspaceName = String(body.workspace_name ?? "").trim();
  const workspaceCode = String(body.workspace_code ?? "").trim().toLowerCase();
  const rawPhone = String(body.whatsapp_number ?? "").trim().replace(/[\s\-()]/g, "");
  const whatsappNumber = rawPhone ? (rawPhone.startsWith("+") ? rawPhone : `+${rawPhone}`) : null;

  if (!USERNAME_RE.test(username)) {
    return json(400, { error: "Username must be 3-32 characters (lowercase letters, numbers, dot, underscore, hyphen)." });
  }
  if (password.length < 8) return json(400, { error: "Password must be at least 8 characters." });
  if (!fullName || fullName.length > 120) return json(400, { error: "Full name is required." });
  if (whatsappNumber && !PHONE_RE.test(whatsappNumber)) {
    return json(400, { error: "Enter a valid WhatsApp number with country code, e.g. +919876543210." });
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: existing } = await admin.from("users").select("id").eq("username", username).maybeSingle();
  if (existing) return json(409, { error: "That username is already taken." });

  let teamId = "";
  let teamSlug = "";
  let role: "admin" | "team_member" = "team_member";
  let createdTeam = false;

  if (mode === "join") {
    if (!workspaceCode) return json(400, { error: "Enter a workspace invite code to join." });
    const { data: team } = await admin.from("teams").select("id, slug").eq("slug", workspaceCode).maybeSingle();
    if (!team) return json(404, { error: "Workspace code not found. Double-check with your admin." });
    teamId = team.id;
    teamSlug = team.slug;
    role = "team_member";
  } else {
    const finalName = workspaceName || `${fullName.split(/\s+/)[0]} Workspace`;
    teamSlug = `${slugify(finalName)}-${crypto.randomUUID().slice(0, 4)}`;
    const { data: team, error: teamErr } = await admin
      .from("teams")
      .insert({ name: finalName, slug: teamSlug, description: "Private collaborative workspace" })
      .select("id, slug")
      .single();
    if (teamErr || !team) return json(500, { error: teamErr?.message ?? "Failed to create workspace." });
    teamId = team.id;
    teamSlug = team.slug;
    role = "admin";
    createdTeam = true;

    await admin.from("workspace_settings").insert({
      team_id: teamId,
      workspace_name: finalName,
      app_url: "http://localhost:3000",
      timezone: "Asia/Kolkata",
      allow_member_project_creation: false,
      allow_member_reassign: true,
      whatsapp_enabled: false,
      whatsapp_reminder_hours_before: 24,
      whatsapp_default_country_code: "+91",
    });
  }

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: `${username}@${INTERNAL_DOMAIN}`,
    password,
    email_confirm: true,
    app_metadata: { team_id: teamId, role },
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
    designation: role === "admin" ? "Workspace Admin" : "Team Member",
    whatsapp_number: whatsappNumber,
    whatsapp_opt_in: Boolean(whatsappNumber),
    role,
    is_active: true,
    must_change_password: false,
  });

  if (profileErr) {
    await admin.auth.admin.deleteUser(userId);
    if (createdTeam) await admin.from("teams").delete().eq("id", teamId);
    return json(500, { error: profileErr.message });
  }

  await admin.from("notification_preferences").insert({ user_id: userId, team_id: teamId });

  return json(201, { ok: true, user_id: userId, team_id: teamId, workspace_code: teamSlug, role });
});
