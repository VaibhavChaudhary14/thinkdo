import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  getTelegramBotUsername,
  getTelegramToken,
  isTelegramConfigured,
  sendRawTelegramMessage,
} from "@/lib/telegram";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: caller } = await supabase
    .from("users")
    .select("id, team_id, full_name, is_active")
    .eq("id", user.id)
    .maybeSingle();

  if (!caller || !caller.is_active) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (!isTelegramConfigured()) {
    return NextResponse.json(
      { error: "TELEGRAM_BOT_TOKEN is not configured in environment variables yet." },
      { status: 503 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const mode = String(body.mode ?? "generate");

  if (mode === "generate") {
    const tokenCode = crypto.randomBytes(6).toString("hex");
    const { error } = await supabase.from("telegram_link_tokens").insert({
      team_id: caller.team_id,
      user_id: caller.id,
      token: tokenCode,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const botUsername = getTelegramBotUsername();
    const deepLink = botUsername
      ? `https://t.me/${botUsername}?start=link_${tokenCode}`
      : null;

    return NextResponse.json({
      ok: true,
      token: tokenCode,
      command: `/start link_${tokenCode}`,
      botUsername: botUsername || null,
      deepLink,
    });
  }

  // Checks DB first (instant in webhook mode), then falls back to Telegram getUpdates for local polling
  if (mode === "sync") {
    const { data: currentProfile } = await supabase
      .from("users")
      .select("telegram_chat_id, telegram_username")
      .eq("id", caller.id)
      .maybeSingle();

    if (currentProfile?.telegram_chat_id) {
      return NextResponse.json({
        ok: true,
        chatId: currentProfile.telegram_chat_id,
        telegramUsername: currentProfile.telegram_username,
      });
    }

    const botToken = getTelegramToken();
    const { data: activeTokens } = await supabase
      .from("telegram_link_tokens")
      .select("id, token")
      .eq("user_id", caller.id)
      .is("used_at", null)
      .order("created_at", { ascending: false })
      .limit(5);

    if (!activeTokens || activeTokens.length === 0) {
      return NextResponse.json({
        ok: false,
        error: "Click 'Connect Telegram' first to generate a link code.",
      });
    }

    const res = await fetch(`https://api.telegram.org/bot${botToken}/getUpdates?limit=30`, {
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: Array<{
        message?: {
          text?: string;
          chat?: { id?: number; username?: string };
        };
      }>;
      description?: string;
    };

    if (!data.ok) {
      return NextResponse.json(
        {
          ok: false,
          error:
            data.description ||
            "Could not check Telegram updates. If a webhook is enabled, linking happens automatically.",
        },
        { status: 400 }
      );
    }

    const tokenSet = new Map(activeTokens.map((t) => [`link_${t.token}`, t.id]));
    for (const upd of (data.result ?? []).reverse()) {
      const text = (upd.message?.text || "").trim();
      const chatId = upd.message?.chat?.id ? String(upd.message.chat.id) : null;
      const tgUser = upd.message?.chat?.username ?? null;
      if (!chatId || !text.startsWith("/start ")) continue;
      const arg = text.slice("/start ".length).trim();
      const tokenRowId = tokenSet.get(arg);
      if (!tokenRowId) continue;

      await supabase
        .from("users")
        .update({
          telegram_chat_id: chatId,
          telegram_username: tgUser,
          telegram_opt_in: true,
        })
        .eq("id", caller.id);

      await supabase
        .from("telegram_link_tokens")
        .update({ used_at: new Date().toISOString() })
        .eq("id", tokenRowId);

      await sendRawTelegramMessage(
        chatId,
        `Hi ${caller.full_name.split(/\s+/)[0]}! Your Telegram is now connected to Thinkdo. You will receive instant task assignments and deadline alerts here.`
      );

      return NextResponse.json({
        ok: true,
        chatId,
        telegramUsername: tgUser,
      });
    }

    return NextResponse.json({
      ok: false,
      error: "No matching /start message found yet. Open the bot in Telegram, press Start, then click Check Connection again.",
    });
  }

  return NextResponse.json({ error: "Unsupported mode." }, { status: 400 });
}
