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
const VALID_ROLES = new Set(["admin", "project_manager", "team_member"]);

function json(status: number, payload: Record<string, unknown>) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizePhone(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const cleaned = input.trim().replace(/[\s\-()]/g, "");
  if (!cleaned) return null;
  if (!PHONE_RE.test(cleaned)) {
    throw new Error("Invalid WhatsApp number. Use E.164 format, e.g. +919876543210.");
  }
  return cleaned.startsWith("+") ? cleaned : `+${cleaned}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json(405, { error: "Method not allowed" });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return json(500, { error: "Server auth configuration missing" });
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return json(401, { error: "Missing authorization token" });
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) {
    return json(401, { error: "Invalid or expired session" });
  }

  const callerId = userData.user.id;
  const { data: caller, error: callerErr } = await admin
    .from("users")
    .select("id, team_id, role, is_active, full_name")
    .eq("id", callerId)
    .maybeSingle();

  if (callerErr || !caller || !caller.is_active) {
    return json(403, { error: "Active workspace profile required" });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Invalid JSON body" });
  }

  const action = String(body.action ?? "");

  // Allow any active user to change their own password
  if (action === "change_own_password") {
    const newPassword = String(body.new_password ?? "");
    if (newPassword.length < 8) {
      return json(400, { error: "Password must be at least 8 characters." });
    }
    const { error: pwErr } = await admin.auth.admin.updateUserById(callerId, {
      password: newPassword,
    });
    if (pwErr) return json(400, { error: pwErr.message });

    await admin
      .from("users")
      .update({ must_change_password: false })
      .eq("id", callerId);

    return json(200, { ok: true });
  }

  // All remaining actions require admin role
  if (caller.role !== "admin") {
    return json(403, { error: "Admin permissions required" });
  }

  try {
    if (action === "create_user") {
      const username = String(body.username ?? "").trim().toLowerCase();
      const password = String(body.password ?? "");
      const fullName = String(body.full_name ?? "").trim();
      const designation = String(body.designation ?? "Team Member").trim() || "Team Member";
      const role = String(body.role ?? "team_member");
      const whatsappNumber = normalizePhone(body.whatsapp_number);
      const whatsappOptIn = body.whatsapp_opt_in !== false;
      const mustChangePassword = body.must_change_password !== false;

      if (!USERNAME_RE.test(username)) {
        return json(400, {
          error: "Username must be 3-32 characters using lowercase letters, numbers, dot, underscore, or hyphen.",
        });
      }
      if (password.length < 8) {
        return json(400, { error: "Initial password must be at least 8 characters." });
      }
      if (!fullName || fullName.length > 120) {
        return json(400, { error: "Full name is required." });
      }
      if (!VALID_ROLES.has(role)) {
        return json(400, { error: "Invalid team role." });
      }

      const { data: existing } = await admin
        .from("users")
        .select("id")
        .eq("username", username)
        .maybeSingle();
      if (existing) {
        return json(409, { error: "That username is already taken." });
      }

      const syntheticEmail = `${username}@${INTERNAL_DOMAIN}`;
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email: syntheticEmail,
        password,
        email_confirm: true,
        app_metadata: { team_id: caller.team_id, role },
        user_metadata: { full_name: fullName, username },
      });

      if (createErr || !created?.user) {
        return json(400, { error: createErr?.message ?? "Failed to create account." });
      }

      const newUserId = created.user.id;
      const { error: profileErr } = await admin.from("users").insert({
        id: newUserId,
        team_id: caller.team_id,
        username,
        full_name: fullName,
        designation,
        whatsapp_number: whatsappNumber,
        whatsapp_opt_in: whatsappOptIn,
        role,
        is_active: true,
        must_change_password: mustChangePassword,
      });

      if (profileErr) {
        await admin.auth.admin.deleteUser(newUserId);
        return json(500, { error: profileErr.message });
      }

      await admin.from("team_memberships").upsert(
        { user_id: newUserId, team_id: caller.team_id, role },
        { onConflict: "user_id,team_id" }
      );

      await admin.from("notification_preferences").insert({
        user_id: newUserId,
        team_id: caller.team_id,
      });

      await admin.from("activity_logs").insert({
        team_id: caller.team_id,
        actor_id: callerId,
        action: "created_user",
        entity_type: "user",
        entity_id: newUserId,
        new_value: `${fullName} (@${username})`,
      });

      return json(201, { ok: true, user_id: newUserId, username });
    }

    if (action === "update_member") {
      const targetId = String(body.user_id ?? "");
      if (!targetId) return json(400, { error: "user_id required" });

      const { data: target } = await admin
        .from("users")
        .select("id, team_id, role, full_name, designation, whatsapp_number")
        .eq("id", targetId)
        .eq("team_id", caller.team_id)
        .maybeSingle();

      if (!target) return json(404, { error: "Team member not found." });

      const updates: Record<string, unknown> = {};
      if (typeof body.full_name === "string" && body.full_name.trim()) {
        updates.full_name = body.full_name.trim();
      }
      if (typeof body.designation === "string" && body.designation.trim()) {
        updates.designation = body.designation.trim();
      }
      if (body.whatsapp_number !== undefined) {
        updates.whatsapp_number = normalizePhone(body.whatsapp_number);
      }
      if (typeof body.whatsapp_opt_in === "boolean") {
        updates.whatsapp_opt_in = body.whatsapp_opt_in;
      }
      if (typeof body.role === "string") {
        if (!VALID_ROLES.has(body.role)) return json(400, { error: "Invalid role." });
        if (targetId === callerId && body.role !== "admin") {
          return json(400, { error: "You cannot remove your own admin role." });
        }
        updates.role = body.role;
      }

      if (Object.keys(updates).length === 0) {
        return json(400, { error: "No updates provided." });
      }

      const { error: updErr } = await admin
        .from("users")
        .update(updates)
        .eq("id", targetId)
        .eq("team_id", caller.team_id);

      if (updErr) return json(500, { error: updErr.message });

      if (updates.role) {
        await admin.auth.admin.updateUserById(targetId, {
          app_metadata: { team_id: caller.team_id, role: updates.role },
        });
      }

      await admin.from("activity_logs").insert({
        team_id: caller.team_id,
        actor_id: callerId,
        action: "updated_user",
        entity_type: "user",
        entity_id: targetId,
        field_name: Object.keys(updates).join(", "),
        new_value: String(updates.full_name ?? target.full_name),
      });

      return json(200, { ok: true });
    }

    if (action === "reset_password") {
      const targetId = String(body.user_id ?? "");
      const newPassword = String(body.new_password ?? "");
      if (!targetId) return json(400, { error: "user_id required" });
      if (newPassword.length < 8) {
        return json(400, { error: "New password must be at least 8 characters." });
      }

      const { data: target } = await admin
        .from("users")
        .select("id, full_name")
        .eq("id", targetId)
        .eq("team_id", caller.team_id)
        .maybeSingle();

      if (!target) return json(404, { error: "Team member not found." });

      const { error: pwErr } = await admin.auth.admin.updateUserById(targetId, {
        password: newPassword,
      });
      if (pwErr) return json(400, { error: pwErr.message });

      await admin
        .from("users")
        .update({ must_change_password: body.must_change_password !== false })
        .eq("id", targetId);

      await admin.from("activity_logs").insert({
        team_id: caller.team_id,
        actor_id: callerId,
        action: "reset_password",
        entity_type: "user",
        entity_id: targetId,
        new_value: target.full_name,
      });

      return json(200, { ok: true });
    }

    if (action === "set_active") {
      const targetId = String(body.user_id ?? "");
      const isActive = Boolean(body.is_active);
      if (!targetId) return json(400, { error: "user_id required" });
      if (targetId === callerId && !isActive) {
        return json(400, { error: "You cannot deactivate your own account." });
      }

      const { data: target } = await admin
        .from("users")
        .select("id, full_name")
        .eq("id", targetId)
        .eq("team_id", caller.team_id)
        .maybeSingle();

      if (!target) return json(404, { error: "Team member not found." });

      const { error: updErr } = await admin
        .from("users")
        .update({ is_active: isActive })
        .eq("id", targetId)
        .eq("team_id", caller.team_id);

      if (updErr) return json(500, { error: updErr.message });

      await admin.auth.admin.updateUserById(targetId, {
        ban_duration: isActive ? "none" : "876600h",
      });

      await admin.from("activity_logs").insert({
        team_id: caller.team_id,
        actor_id: callerId,
        action: isActive ? "activated_user" : "deactivated_user",
        entity_type: "user",
        entity_id: targetId,
        new_value: target.full_name,
      });

      return json(200, { ok: true, is_active: isActive });
    }

    return json(400, { error: `Unknown action: ${action}` });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal error";
    return json(400, { error: message });
  }
});
