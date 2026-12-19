import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  dispatchTelegramNotification,
  getTelegramBotUsername,
  isTelegramConfigured,
  notifyTaskAssigneesTelegram,
  type TelegramEventType,
} from "@/lib/telegram";
import type { TaskPriority } from "@/types/database";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: caller } = await supabase
    .from("users")
    .select("id, team_id, role, full_name, telegram_chat_id, is_active")
    .eq("id", user.id)
    .maybeSingle();

  if (!caller || !caller.is_active) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const mode = String(body.mode ?? "");

  if (mode === "status") {
    return NextResponse.json({
      configured: isTelegramConfigured(),
      botUsername: getTelegramBotUsername() || null,
    });
  }

  if (mode === "test") {
    const targetChatId = String(body.chatId ?? caller.telegram_chat_id ?? "").trim() || null;
    const result = await dispatchTelegramNotification(supabase, {
      teamId: caller.team_id,
      recipientUserId: caller.id,
      recipientName: caller.full_name,
      chatId: targetChatId,
      eventType: "test_message",
      idempotencyKey: `tg:test:${caller.id}:${Date.now()}`,
      projectName: "Thinkdo Setup Check",
      taskTitle: "Telegram instant notifications verified",
      priority: "medium",
      dueDate: new Date().toISOString().slice(0, 10),
    });
    return NextResponse.json(result);
  }

  if (mode === "task_event") {
    const taskId = String(body.taskId ?? "");
    const recipientIds = Array.isArray(body.recipientIds)
      ? body.recipientIds.map(String)
      : [];
    const eventType = String(body.eventType ?? "task_assigned") as TelegramEventType;

    const { data: task } = await supabase
      .from("tasks")
      .select("id, title, description, priority, due_date, project_id, projects(name)")
      .eq("id", taskId)
      .eq("team_id", caller.team_id)
      .maybeSingle();

    if (!task) {
      return NextResponse.json({ error: "Task not found." }, { status: 404 });
    }

    const projectRel = task.projects as unknown as { name?: string } | Array<{ name?: string }> | null;
    const projectName = Array.isArray(projectRel) ? projectRel[0]?.name : projectRel?.name;

    await notifyTaskAssigneesTelegram(supabase, {
      teamId: caller.team_id,
      actorId: caller.id,
      actorName: caller.full_name,
      projectId: task.project_id,
      projectName: projectName || "Workspace Project",
      taskId: task.id,
      taskTitle: task.title,
      taskDescription: task.description,
      priority: task.priority as TaskPriority,
      dueDate: task.due_date,
      recipientIds,
      eventType,
    });

    return NextResponse.json({ ok: true });
  }

  if (mode === "retry") {
    if (caller.role !== "admin") {
      return NextResponse.json({ error: "Admin role required." }, { status: 403 });
    }
    const logId = String(body.logId ?? "");
    const { data: log } = await supabase
      .from("telegram_message_logs")
      .select("*")
      .eq("id", logId)
      .eq("team_id", caller.team_id)
      .maybeSingle();

    if (!log) return NextResponse.json({ error: "Log not found." }, { status: 404 });

    const { data: recipient } = log.recipient_user_id
      ? await supabase.from("users").select("full_name, telegram_chat_id").eq("id", log.recipient_user_id).maybeSingle()
      : { data: null };

    const result = await dispatchTelegramNotification(supabase, {
      teamId: caller.team_id,
      recipientUserId: log.recipient_user_id || caller.id,
      recipientName: recipient?.full_name || "Team Member",
      chatId: recipient?.telegram_chat_id || log.telegram_chat_id,
      projectId: log.project_id,
      taskId: log.task_id,
      eventType: (log.event_type as TelegramEventType) || "task_assigned",
      idempotencyKey: `tg:retry:${log.id}:${Date.now()}`,
      customBody: log.payload_preview,
    });

    await supabase
      .from("telegram_message_logs")
      .update({ attempts: (log.attempts ?? 0) + 1 })
      .eq("id", log.id);

    return NextResponse.json(result);
  }

  return NextResponse.json({ error: "Unsupported mode." }, { status: 400 });
}
