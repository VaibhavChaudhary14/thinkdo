import { NextResponse } from "next/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { sendRawTelegramMessage } from "@/lib/telegram";

export async function POST(request: Request) {
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (expectedSecret) {
    const provided = request.headers.get("x-telegram-bot-api-secret-token") || "";
    if (provided !== expectedSecret) {
      return NextResponse.json({ error: "Invalid secret token" }, { status: 401 });
    }
  }

  const update = (await request.json().catch(() => null)) as {
    message?: {
      text?: string;
      chat?: { id?: number; username?: string; first_name?: string };
    };
  } | null;

  const text = (update?.message?.text || "").trim();
  const chatId = update?.message?.chat?.id ? String(update.message.chat.id) : null;
  const tgUsername = update?.message?.chat?.username ?? null;

  if (!chatId) return NextResponse.json({ ok: true });

  if (text === "/help") {
    await sendRawTelegramMessage(
      chatId,
      [
        "Thinkdo Alerts Help",
        "",
        "1. Open Thinkdo and go to Settings.",
        "2. Click Connect Telegram.",
        "3. Open the generated link and tap Start here.",
        "",
        "Commands:",
        "/start - Connect your Thinkdo account",
        "/status - Check your link status",
        "/help - Show this guide",
        "",
        "Manage which alerts you receive in Thinkdo > Settings.",
      ].join("\n")
    );
    return NextResponse.json({ ok: true });
  }

  if (text === "/status") {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    if (!url || !serviceKey) {
      await sendRawTelegramMessage(
        chatId,
        `Your Telegram Chat ID is ${chatId}. Check your link status inside Thinkdo > Settings.`
      );
      return NextResponse.json({ ok: true });
    }
    const admin = createAdminClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: profile } = await admin
      .from("users")
      .select("full_name, username, telegram_opt_in")
      .eq("telegram_chat_id", chatId)
      .maybeSingle();

    if (!profile) {
      await sendRawTelegramMessage(
        chatId,
        "Not linked yet. Open Thinkdo > Settings > Connect Telegram to link this chat."
      );
    } else {
      await sendRawTelegramMessage(
        chatId,
        `Linked to ${profile.full_name} (@${profile.username}). Alerts are ${profile.telegram_opt_in ? "ON" : "OFF"}.`
      );
    }
    return NextResponse.json({ ok: true });
  }

  if (!text.startsWith("/start link_")) {
    await sendRawTelegramMessage(
      chatId,
      "To connect your Thinkdo account, open Thinkdo > Settings > Connect Telegram and tap the link. Send /help for instructions."
    );
    return NextResponse.json({ ok: true });
  }

  const tokenCode = text.slice("/start link_".length).trim();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !serviceKey) {
    await sendRawTelegramMessage(
      chatId,
      "Received your link request. Please return to Thinkdo Settings and click 'Check Connection' to finish linking."
    );
    return NextResponse.json({ ok: true, note: "SUPABASE_SERVICE_ROLE_KEY not set for webhook write." });
  }

  const admin = createAdminClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: linkRow } = await admin
    .from("telegram_link_tokens")
    .select("id, user_id, used_at, expires_at")
    .eq("token", tokenCode)
    .maybeSingle();

  if (!linkRow || linkRow.used_at || new Date(linkRow.expires_at) < new Date()) {
    await sendRawTelegramMessage(
      chatId,
      "That link code expired or was already used. Generate a new link in Thinkdo > Settings."
    );
    return NextResponse.json({ ok: true });
  }

  await admin
    .from("users")
    .update({
      telegram_chat_id: chatId,
      telegram_username: tgUsername,
      telegram_opt_in: true,
    })
    .eq("id", linkRow.user_id);

  await admin
    .from("telegram_link_tokens")
    .update({ used_at: new Date().toISOString() })
    .eq("id", linkRow.id);

  await sendRawTelegramMessage(
    chatId,
    "Connected! You will now receive instant Thinkdo task assignments, priority alerts, and deadline reminders here."
  );

  return NextResponse.json({ ok: true });
}
