import { NextResponse } from "next/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { notifyTaskAssigneesTelegram } from "@/lib/telegram";
import type { TaskPriority } from "@/types/database";

export async function POST(request: Request) {
  const cronSecret = process.env.TELEGRAM_REMINDER_CRON_SECRET?.trim();
  if (!cronSecret) {
    return NextResponse.json({ error: "TELEGRAM_REMINDER_CRON_SECRET is not set." }, { status: 503 });
  }

  const auth = request.headers.get("authorization") ?? "";
  if (auth !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) {
    return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY required for scheduled reminders." }, { status: 503 });
  }

  const admin = createAdminClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

  const { data: tasks } = await admin
    .from("tasks")
    .select("id, team_id, project_id, title, description, priority, due_date, projects(name), task_assignees(user_id)")
    .neq("status", "completed")
    .gte("due_date", today)
    .lte("due_date", tomorrow);

  let processed = 0;
  for (const t of tasks ?? []) {
    const assignees = ((t.task_assignees as Array<{ user_id: string }>) ?? []).map((a) => a.user_id);
    if (assignees.length === 0) continue;
    const projectRel = t.projects as unknown as { name?: string } | Array<{ name?: string }> | null;
    const projectName = Array.isArray(projectRel) ? projectRel[0]?.name : projectRel?.name;

    await notifyTaskAssigneesTelegram(admin, {
      teamId: t.team_id,
      actorId: assignees[0],
      actorName: "Thinkdo Reminder",
      projectId: t.project_id,
      projectName: projectName || "Workspace Project",
      taskId: t.id,
      taskTitle: t.title,
      taskDescription: t.description,
      priority: t.priority as TaskPriority,
      dueDate: t.due_date,
      recipientIds: assignees,
      eventType: "deadline_reminder",
      idempotencySuffix: `day:${today}`,
    });
    processed++;
  }

  return NextResponse.json({ ok: true, processed });
}
