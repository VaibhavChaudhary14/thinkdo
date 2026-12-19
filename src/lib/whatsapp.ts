import type { SupabaseClient } from "@supabase/supabase-js";
import { formatWhatsappDate, TASK_PRIORITY_META } from "@/lib/utils";
import type { TaskPriority } from "@/types/database";

export type WhatsappEventType =
  | "task_assigned"
  | "task_reassigned"
  | "deadline_changed"
  | "deadline_reminder"
  | "urgent_task"
  | "project_announcement"
  | "test_message";

export interface WhatsappMessageInput {
  teamId: string;
  recipientUserId: string;
  recipientName: string;
  recipientPhone: string | null;
  projectId?: string | null;
  projectName?: string;
  taskId?: string | null;
  taskTitle?: string;
  taskDescription?: string;
  priority?: TaskPriority;
  dueDate?: string | null;
  eventType: WhatsappEventType;
  idempotencyKey: string;
  customBody?: string;
  workspaceName?: string;
  useTemplate?: boolean;
  templateName?: string | null;
  templateLang?: string | null;
}

export function isWhatsappConfigured(): boolean {
  return Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN?.trim() &&
      process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
  );
}

export function formatWhatsappBody(input: WhatsappMessageInput): string {
  if (input.customBody) return input.customBody;
  const firstName = input.recipientName.trim().split(/\s+/)[0] || input.recipientName;
  const brand = input.workspaceName || "Thinkdo";
  const priorityLabel = input.priority ? TASK_PRIORITY_META[input.priority].label : "Medium";
  const deadline = formatWhatsappDate(input.dueDate);
  const desc = (input.taskDescription || "").trim();

  const headerByEvent: Record<WhatsappEventType, string> = {
    task_assigned: "You have been assigned a new task.",
    task_reassigned: "A task has been reassigned to you.",
    deadline_changed: "A task deadline has been updated.",
    deadline_reminder: "Reminder: This task deadline is coming up.",
    urgent_task: "Urgent task alert requiring your attention.",
    project_announcement: "Project announcement.",
    test_message: "This is a test notification from Thinkdo.",
  };

  const lines = [
    `Hi ${firstName}!`,
    "",
    headerByEvent[input.eventType],
    "",
  ];

  if (input.projectName) lines.push(`Project: ${input.projectName}`);
  if (input.taskTitle) lines.push(`Task: ${input.taskTitle}`);
  if (input.priority) lines.push(`Priority: ${priorityLabel}`);
  if (input.dueDate !== undefined) lines.push(`Deadline: ${deadline}`);

  if (desc) {
    lines.push("", "Description:", desc.slice(0, 400));
  }

  lines.push(
    "",
    `Please open the ${brand} platform to view the complete task and update its progress.`,
    "",
    "Thank you!"
  );

  return lines.join("\n");
}

function normalizePhoneForMeta(phone: string): string {
  return phone.replace(/[^\d]/g, "");
}

export async function dispatchWhatsappNotification(
  supabase: SupabaseClient,
  input: WhatsappMessageInput
): Promise<{ ok: boolean; status: string; logId?: string; error?: string }> {
  const preview = formatWhatsappBody(input);

  // Check idempotency key first so we never duplicate sends
  const { data: existingLog } = await supabase
    .from("whatsapp_message_logs")
    .select("id, status")
    .eq("idempotency_key", input.idempotencyKey)
    .maybeSingle();

  if (existingLog) {
    return { ok: true, status: existingLog.status, logId: existingLog.id };
  }

  if (!input.recipientPhone) {
    const { data: inserted } = await supabase
      .from("whatsapp_message_logs")
      .insert({
        team_id: input.teamId,
        recipient_user_id: input.recipientUserId,
        project_id: input.projectId ?? null,
        task_id: input.taskId ?? null,
        event_type: input.eventType,
        idempotency_key: input.idempotencyKey,
        phone_e164: null,
        payload_preview: preview,
        status: "skipped",
        attempts: 0,
        last_error: "Recipient has no WhatsApp number configured.",
      })
      .select("id")
      .single();
    return { ok: false, status: "skipped", logId: inserted?.id };
  }

  if (!isWhatsappConfigured()) {
    const { data: inserted } = await supabase
      .from("whatsapp_message_logs")
      .insert({
        team_id: input.teamId,
        recipient_user_id: input.recipientUserId,
        project_id: input.projectId ?? null,
        task_id: input.taskId ?? null,
        event_type: input.eventType,
        idempotency_key: input.idempotencyKey,
        phone_e164: input.recipientPhone,
        payload_preview: preview,
        status: "not_configured",
        attempts: 0,
        last_error: "Meta WhatsApp Cloud API credentials are not set in environment variables.",
      })
      .select("id")
      .single();
    return { ok: false, status: "not_configured", logId: inserted?.id };
  }

  const token = process.env.WHATSAPP_ACCESS_TOKEN!.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID!.trim();
  const version = process.env.WHATSAPP_API_VERSION?.trim() || "v21.0";
  const endpoint = `https://graph.facebook.com/${version}/${phoneNumberId}/messages`;

  const bodyPayload =
    input.useTemplate && input.templateName
      ? {
          messaging_product: "whatsapp",
          to: normalizePhoneForMeta(input.recipientPhone),
          type: "template",
          template: {
            name: input.templateName,
            language: { code: input.templateLang || "en_US" },
            components: [
              {
                type: "body",
                parameters: [
                  { type: "text", text: input.recipientName },
                  { type: "text", text: input.projectName || "Thinkdo" },
                  { type: "text", text: input.taskTitle || "New Task" },
                  { type: "text", text: formatWhatsappDate(input.dueDate) },
                ],
              },
            ],
          },
        }
      : {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: normalizePhoneForMeta(input.recipientPhone),
          type: "text",
          text: { preview_url: false, body: preview },
        };

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(bodyPayload),
    });

    const data = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };

    if (!res.ok) {
      const errorMsg = data.error?.message || `Meta API returned HTTP ${res.status}`;
      const nextRetry = new Date(Date.now() + 5 * 60 * 1000).toISOString();
      const { data: inserted } = await supabase
        .from("whatsapp_message_logs")
        .insert({
          team_id: input.teamId,
          recipient_user_id: input.recipientUserId,
          project_id: input.projectId ?? null,
          task_id: input.taskId ?? null,
          event_type: input.eventType,
          idempotency_key: input.idempotencyKey,
          phone_e164: input.recipientPhone,
          payload_preview: preview,
          status: "failed",
          attempts: 1,
          last_error: errorMsg,
          next_retry_at: nextRetry,
        })
        .select("id")
        .single();
      return { ok: false, status: "failed", logId: inserted?.id, error: errorMsg };
    }

    const messageId = data.messages?.[0]?.id ?? null;
    const { data: inserted } = await supabase
      .from("whatsapp_message_logs")
      .insert({
        team_id: input.teamId,
        recipient_user_id: input.recipientUserId,
        project_id: input.projectId ?? null,
        task_id: input.taskId ?? null,
        event_type: input.eventType,
        idempotency_key: input.idempotencyKey,
        phone_e164: input.recipientPhone,
        payload_preview: preview,
        provider_message_id: messageId,
        status: "sent",
        attempts: 1,
        sent_at: new Date().toISOString(),
      })
      .select("id")
      .single();

    return { ok: true, status: "sent", logId: inserted?.id };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : "Network error calling WhatsApp API";
    const { data: inserted } = await supabase
      .from("whatsapp_message_logs")
      .insert({
        team_id: input.teamId,
        recipient_user_id: input.recipientUserId,
        project_id: input.projectId ?? null,
        task_id: input.taskId ?? null,
        event_type: input.eventType,
        idempotency_key: input.idempotencyKey,
        phone_e164: input.recipientPhone,
        payload_preview: preview,
        status: "failed",
        attempts: 1,
        last_error: errorMsg,
        next_retry_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      })
      .select("id")
      .single();
    return { ok: false, status: "failed", logId: inserted?.id, error: errorMsg };
  }
}

export async function notifyTaskAssignees(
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
    eventType: WhatsappEventType;
    idempotencySuffix?: string;
  }
) {
  const uniqueIds = Array.from(new Set(params.recipientIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  const [{ data: settings }, { data: recipients }, { data: prefs }] = await Promise.all([
    supabase
      .from("workspace_settings")
      .select("workspace_name, whatsapp_enabled, whatsapp_use_template, whatsapp_template_name, whatsapp_template_lang")
      .eq("team_id", params.teamId)
      .maybeSingle(),
    supabase
      .from("users")
      .select("id, full_name, whatsapp_number, whatsapp_opt_in, is_active")
      .eq("team_id", params.teamId)
      .in("id", uniqueIds),
    supabase
      .from("notification_preferences")
      .select("*")
      .in("user_id", uniqueIds),
  ]);

  const prefsMap = new Map((prefs ?? []).map((p) => [p.user_id as string, p]));

  const titleByEvent: Record<WhatsappEventType, string> = {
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

    // Create in-app notification for everyone except self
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

    // Check user WhatsApp opt-in and preference
    const p = prefsMap.get(r.id);
    const prefAllowed = (() => {
      if (!r.whatsapp_opt_in) return false;
      if (!p) return true;
      switch (params.eventType) {
        case "task_assigned":
          return p.whatsapp_task_assigned;
        case "task_reassigned":
          return p.whatsapp_task_reassigned;
        case "deadline_changed":
          return p.whatsapp_deadline_changed;
        case "deadline_reminder":
          return p.whatsapp_deadline_reminder;
        case "urgent_task":
          return p.whatsapp_urgent_task;
        case "project_announcement":
          return p.whatsapp_project_announcements;
        default:
          return true;
      }
    })();

    if (!prefAllowed) continue;
    if (settings && !settings.whatsapp_enabled && isWhatsappConfigured()) continue;

    const suffix = params.idempotencySuffix || `${new Date().toISOString().slice(0, 16)}`;
    await dispatchWhatsappNotification(supabase, {
      teamId: params.teamId,
      recipientUserId: r.id,
      recipientName: r.full_name,
      recipientPhone: r.whatsapp_number,
      projectId: params.projectId,
      projectName: params.projectName,
      taskId: params.taskId,
      taskTitle: params.taskTitle,
      taskDescription: params.taskDescription,
      priority: params.priority,
      dueDate: params.dueDate,
      eventType: params.eventType,
      idempotencyKey: `${params.eventType}:${params.taskId}:${r.id}:${suffix}`,
      workspaceName: settings?.workspace_name || "Thinkdo",
      useTemplate: Boolean(settings?.whatsapp_use_template),
      templateName: settings?.whatsapp_template_name ?? null,
      templateLang: settings?.whatsapp_template_lang ?? "en_US",
    });
  }
}
