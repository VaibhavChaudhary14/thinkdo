import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const ok = () =>
  new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

async function sendTelegram(token: string, chatId: string, text: string) {
  if (!token) return;
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      disable_web_page_preview: true,
    }),
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return ok();

  const token = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
  const secret = Deno.env.get("TELEGRAM_WEBHOOK_SECRET") ?? "";
  if (secret && (req.headers.get("x-telegram-bot-api-secret-token") ?? "") !== secret) {
    return new Response("Unauthorized", { status: 401 });
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false, autoRefreshToken: false } }
  );

  const upd = (await req.json().catch(() => null)) as {
    message?: { text?: string; chat?: { id?: number; username?: string; first_name?: string } };
    edited_message?: { text?: string; chat?: { id?: number; username?: string; first_name?: string } };
  } | null;

  const msg = upd?.message ?? upd?.edited_message;
  const chatId = msg?.chat?.id ? String(msg.chat.id) : null;
  const text = (msg?.text ?? "").trim();
  const tgUser = msg?.chat?.username ?? null;
  const tgName = msg?.chat?.first_name ?? "there";

  if (!chatId) return ok();

  if (text.startsWith("/start link_")) {
    const code = text.slice("/start link_".length).trim();
    const { data: row } = await admin
      .from("telegram_link_tokens")
      .select("id, user_id, used_at, expires_at")
      .eq("token", code)
      .maybeSingle();

    if (!row || row.used_at || new Date(row.expires_at) < new Date()) {
      await sendTelegram(
        token,
        chatId,
        "That link code expired or was already used. Open Thinkdo > Settings > Connect Telegram to generate a fresh link."
      );
      return ok();
    }

    const { data: u } = await admin
      .from("users")
      .update({ telegram_chat_id: chatId, telegram_username: tgUser, telegram_opt_in: true })
      .eq("id", row.user_id)
      .select("full_name, username")
      .single();

    await admin
      .from("telegram_link_tokens")
      .update({ used_at: new Date().toISOString() })
      .eq("id", row.id);

    const firstName = u?.full_name?.split(/\s+/)[0] ?? tgName;
    await sendTelegram(
      token,
      chatId,
      `Hi ${firstName}! Your Telegram is now connected to Thinkdo (@${u?.username ?? "user"}).\n\nYou will receive instant alerts for task assignments, reassignments, deadline changes, urgent tasks, and reminders.\n\nCommands: /status /tasks /help`
    );
    return ok();
  }

  if (text === "/help") {
    await sendTelegram(
      token,
      chatId,
      "Thinkdo Alerts Help\n\nHow to link your account:\n1. Open Thinkdo and sign in.\n2. Go to Settings > Connect Telegram.\n3. Tap the generated link and press Start here.\n\nCommands:\n/start - Welcome & link status\n/status - Check connection & task counts\n/tasks - View your open Thinkdo tasks\n/help - Show this guide\n\nCustomize alert toggles anytime inside Thinkdo > Settings."
    );
    return ok();
  }

  const { data: profile } = await admin
    .from("users")
    .select("id, team_id, full_name, username, role, telegram_opt_in, teams(name)")
    .eq("telegram_chat_id", chatId)
    .maybeSingle();

  if (text === "/start") {
    if (profile) {
      const tRel = profile.teams as { name?: string } | Array<{ name?: string }> | null;
      const ws = Array.isArray(tRel) ? tRel[0]?.name : tRel?.name;
      await sendTelegram(
        token,
        chatId,
        `Hi ${profile.full_name.split(/\s+/)[0]}! You are connected to Thinkdo${ws ? ` (${ws})` : ""}.\n\nNotifications are ${profile.telegram_opt_in ? "ON" : "OFF"}.\nUse /tasks to view your open tasks or /status for a summary.`
      );
    } else {
      await sendTelegram(
        token,
        chatId,
        `Hi ${tgName}! Your Telegram is not linked to a Thinkdo account yet.\n\nOpen Thinkdo > Settings > Connect Telegram, tap the generated link, and press Start.`
      );
    }
    return ok();
  }

  if (text === "/status") {
    if (!profile) {
      await sendTelegram(
        token,
        chatId,
        `Not linked yet.\n\nOpen Thinkdo > Settings > Connect Telegram to link this chat.\nChat ID: ${chatId}`
      );
      return ok();
    }

    const { data: ass } = await admin
      .from("task_assignees")
      .select("task_id")
      .eq("user_id", profile.id);
    const ids = (ass ?? []).map((a: { task_id: string }) => a.task_id);
    let open = 0;
    let overdue = 0;
    let today = 0;
    if (ids.length > 0) {
      const { data: tasks } = await admin
        .from("tasks")
        .select("status, due_date")
        .in("id", ids)
        .neq("status", "completed");
      const dNow = new Date().toISOString().slice(0, 10);
      for (const t of tasks ?? []) {
        open++;
        if (t.due_date === dNow) today++;
        else if (t.due_date && t.due_date < dNow) overdue++;
      }
    }
    const tRel = profile.teams as { name?: string } | Array<{ name?: string }> | null;
    const ws = Array.isArray(tRel) ? tRel[0]?.name : tRel?.name;
    await sendTelegram(
      token,
      chatId,
      `Thinkdo Status\n\nAccount: ${profile.full_name} (@${profile.username})\nWorkspace: ${ws ?? "Thinkdo"}\nAlerts: ${profile.telegram_opt_in ? "ON" : "OFF"}\nOpen tasks: ${open}\nDue today: ${today}\nOverdue: ${overdue}`
    );
    return ok();
  }

  if (text === "/tasks") {
    if (!profile) {
      await sendTelegram(token, chatId, "Link your Thinkdo account first in Settings > Connect Telegram.");
      return ok();
    }
    const { data: ass } = await admin
      .from("task_assignees")
      .select("task_id")
      .eq("user_id", profile.id);
    const ids = (ass ?? []).map((a: { task_id: string }) => a.task_id);
    if (ids.length === 0) {
      await sendTelegram(token, chatId, "You have no assigned tasks right now.");
      return ok();
    }
    const { data: tasks } = await admin
      .from("tasks")
      .select("title, priority, status, due_date, projects(name)")
      .in("id", ids)
      .neq("status", "completed")
      .order("due_date", { ascending: true, nullsFirst: false })
      .limit(8);

    if (!tasks || tasks.length === 0) {
      await sendTelegram(token, chatId, "All clear! Zero open tasks assigned to you.");
      return ok();
    }
    const lines = tasks.map((t: { title: string; priority: string; due_date: string | null; projects: unknown }) => {
      const pRel = t.projects as { name?: string } | Array<{ name?: string }> | null;
      const pn = Array.isArray(pRel) ? pRel[0]?.name : pRel?.name;
      return `• ${t.title} [${t.priority.toUpperCase()}]${pn ? ` - ${pn}` : ""}${t.due_date ? ` (due ${t.due_date})` : ""}`;
    });
    await sendTelegram(token, chatId, `Your Open Thinkdo Tasks:\n\n${lines.join("\n")}`);
    return ok();
  }

  await sendTelegram(token, chatId, "Commands: /start, /status, /tasks, /help");
  return ok();
});
