import type { SupabaseClient } from "@supabase/supabase-js";
import { formatWhatsappDate, TASK_PRIORITY_META } from "@/lib/utils";
import type { TaskPriority } from "@/types/database";

export type TelegramEventType =
  | "task_assigned"
  | "task_reassigned"
  | "deadline_changed"
  | "deadline_reminder"
  | "urgent_task"
  | "project_announcement"
  | "test_message";

export interface TelegramMessageInput {
  teamId: string;
  recipientUserId: string;
  recipientName: string;
  chatId: string | null;
  projectId?: string | null;
  projectName?: string;
  taskId?: string | null;
  taskTitle?: string;
  taskDescription?: string;
  priority?: TaskPriority;
  dueDate?: string | null;
  eventType: TelegramEventType;
  idempotencyKey: string;
  customBody?: string;
  workspaceName?: string;
  appUrl?: string;
}

export function getTelegramToken(): string {
  return process.env.TELEGRAM_BOT_TOKEN?.trim() || "";
}

export function getTelegramBotUsername(): string {
  return (process.env.TELEGRAM_BOT_USERNAME?.trim() || "").replace(/^@/, "");
}

export function isTelegramConfigured(): boolean {
  return Boolean(getTelegramToken());
}

export function formatTelegramBody(input: TelegramMessageInput): string {
  if (input.customBody) return input.customBody;
  const firstName = input.recipientName.trim().split(/\s+/)[0] || input.recipientName;
  const brand = input.workspaceName || "Thinkdo";
  const priorityLabel = input.priority ? TASK_PRIORITY_META[input.priority].label : "Medium";
  const deadline = formatWhatsappDate(input.dueDate);
  const desc = (input.taskDescription || "").trim();

  const headerByEvent: Record<TelegramEventType, string> = {
    task_assigned: "You have been assigned a new task.",
    task_reassigned: "A task has been reassigned to you.",
    deadline_changed: "A task deadline has been updated.",
    deadline_reminder: "Reminder: This task deadline is coming up.",
    urgent_task: "URGENT: A task needs your immediate attention.",
    project_announcement: "Project announcement.",
    test_message: `Telegram alerts are connected to ${brand}!`,
  };

  const lines = [`Hi ${firstName}!`, "", headerByEvent[input.eventType], ""];

  if (input.projectName) lines.push(`Project: ${input.projectName}`);
  if (input.taskTitle) lines.push(`Task: ${input.taskTitle}`);
  if (input.priority) lines.push(`Priority: ${priorityLabel}`);
  if (input.dueDate !== undefined) lines.push(`Deadline: ${deadline}`);

  if (desc) {
    lines.push("", "Description:", desc.slice(0, 400));
  }

  const baseUrl = (input.appUrl || process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
  if (baseUrl && input.projectId) {
    lines.push("", `Open in ${brand}: ${baseUrl}/projects/${input.projectId}`);
  } else {
    lines.push("", `Open ${brand} to view details and update progress.`);
  }

  return lines.join("\n");
}

export async function sendRawTelegramMessage(
  chatId: string,
  text: string
): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const token = getTelegramToken();
  if (!token) {
    return { ok: false, error: "TELEGRAM_BOT_TOKEN is not set in environment variables." };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: { message_id?: number };
      description?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.description || `Telegram HTTP ${res.status}` };
    }
    return { ok: true, messageId: data.result?.message_id ? String(data.result.message_id) : undefined };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Network error calling Telegram API" };
  }
}

export async function dispatchTelegramNotification(
  supabase: SupabaseClient,
  input: TelegramMessageInput
): Promise<{ ok: boolean; status: string; logId?: string; error?: string }> {
  const preview = formatTelegramBody(input);

  const { data: existingLog } = await supabase
    .from("telegram_message_logs")
    .select("id, status")
    .eq("idempotency_key", input.idempotencyKey)
    .maybeSingle();

  if (existingLog) {
    return { ok: true, status: existingLog.status, logId: existingLog.id };
  }

  if (!input.chatId) {
    const { data: inserted } = await supabase
      .from("telegram_message_logs")
      .insert({
        team_id: input.teamId,
        recipient_user_id: input.recipientUserId,
        project_id: input.projectId ?? null,
        task_id: input.taskId ?? null,
        event_type: input.eventType,
        idempotency_key: input.idempotencyKey,
        telegram_chat_id: null,
        payload_preview: preview,
        status: "skipped",
        attempts: 0,
        last_error: "Recipient has not linked their Telegram account yet.",
      })
      .select("id")
      .single();
    return { ok: false, status: "skipped", logId: inserted?.id };
  }

  if (!isTelegramConfigured()) {
    const { data: inserted } = await supabase
      .from("telegram_message_logs")
      .insert({
        team_id: input.teamId,
        recipient_user_id: input.recipientUserId,
        project_id: input.projectId ?? null,
        task_id: input.taskId ?? null,
        event_type: input.eventType,
        idempotency_key: input.idempotencyKey,
        telegram_chat_id: input.chatId,
        payload_preview: preview,
        status: "not_configured",
        attempts: 0,
        last_error: "TELEGRAM_BOT_TOKEN is not set in environment variables.",
      })
      .select("id")
      .single();
    return { ok: false, status: "not_configured", logId: inserted?.id };
  }

  const sendRes = await sendRawTelegramMessage(input.chatId, preview);
  const { data: inserted } = await supabase
    .from("telegram_message_logs")
    .insert({
      team_id: input.teamId,
      recipient_user_id: input.recipientUserId,
      project_id: input.projectId ?? null,
      task_id: input.taskId ?? null,
      event_type: input.eventType,
      idempotency_key: input.idempotencyKey,
      telegram_chat_id: input.chatId,
      payload_preview: preview,
      provider_message_id: sendRes.messageId ?? null,
      status: sendRes.ok ? "sent" : "failed",
      attempts: 1,
      last_error: sendRes.ok ? null : sendRes.error ?? "Delivery failed",
      sent_at: sendRes.ok ? new Date().toISOString() : null,
    })
    .select("id")
    .single();

  return {
    ok: sendRes.ok,
    status: sendRes.ok ? "sent" : "failed",
    logId: inserted?.id,
    error: sendRes.error,
  };
}

export async function notifyTaskAssigneesTelegram(
  supabase: SupabaseClient,
  params: {
    teamId: string;
    actorId: string;
    actorName: string;
    projectId: string;
    projectName: string;
    taskId: string;
    taskTitle: string;
    taskDescription?: string;
    priority: TaskPriority;
    dueDate: string | null;
    recipientIds: string[];
    eventType: TelegramEventType;
    idempotencySuffix?: string;
  }
) {
  const uniqueIds = Array.from(new Set(params.recipientIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  const [{ data: settings }, { data: recipients }, { data: prefs }] = await Promise.all([
    supabase
      .from("workspace_settings")
      .select("workspace_name, app_url, telegram_enabled")
      .eq("team_id", params.teamId)
      .maybeSingle(),
    supabase
      .from("users")
      .select("id, full_name, telegram_chat_id, telegram_opt_in, is_active")
      .eq("team_id", params.teamId)
      .in("id", uniqueIds),
    supabase.from("notification_preferences").select("*").in("user_id", uniqueIds),
  ]);

  const prefsMap = new Map((prefs ?? []).map((p) => [p.user_id as string, p]));

  const titleByEvent: Record<TelegramEventType, string> = {
    task_assigned: "New task assigned",
    task_reassigned: "Task reassigned to you",
    deadline_changed: "Task deadline changed",
    deadline_reminder: "Task deadline reminder",
    urgent_task: "Urgent task alert",
    project_announcement: "Project announcement",
    test_message: "Test notification",
  };

  for (const r of recipients ?? []) {
    if (!r.is_active) continue;

    // Always create in-app notification for everyone except self
    if (r.id !== params.actorId || params.eventType === "deadline_reminder") {
      await supabase.from("notifications").insert({
        team_id: params.teamId,
        user_id: r.id,
        actor_id: params.actorId,
        project_id: params.projectId,
        task_id: params.taskId,
        type: params.eventType,
        title: titleByEvent[params.eventType],
        body: `${params.taskTitle} in ${params.projectName} (${params.actorName})`,
      });
    }

    if (r.telegram_opt_in === false) continue;
    if (settings && settings.telegram_enabled === false) continue;

    const p = prefsMap.get(r.id);
    const prefAllowed = (() => {
      if (!p) return true;
      switch (params.eventType) {
        case "task_assigned":
          return p.telegram_task_assigned !== false;
        case "task_reassigned":
          return p.telegram_task_reassigned !== false;
        case "deadline_changed":
          return p.telegram_deadline_changed !== false;
        case "deadline_reminder":
          return p.telegram_deadline_reminder !== false;
        case "urgent_task":
          return p.telegram_urgent_task !== false;
        case "project_announcement":
          return p.telegram_project_announcements !== false;
        default:
          return true;
      }
    })();

    if (!prefAllowed) continue;

    const suffix = params.idempotencySuffix || new Date().toISOString().slice(0, 16);
    await dispatchTelegramNotification(supabase, {
      teamId: params.teamId,
      recipientUserId: r.id,
      recipientName: r.full_name,
      chatId: r.telegram_chat_id ?? null,
      projectId: params.projectId,
      projectName: params.projectName,
      taskId: params.taskId,
      taskTitle: params.taskTitle,
      taskDescription: params.taskDescription,
      priority: params.priority,
      dueDate: params.dueDate,
      eventType: params.eventType,
      idempotencyKey: `tg:${params.eventType}:${params.taskId}:${r.id}:${suffix}`,
      workspaceName: settings?.workspace_name || "Thinkdo",
      appUrl: settings?.app_url || process.env.NEXT_PUBLIC_APP_URL,
    });
  }
}
