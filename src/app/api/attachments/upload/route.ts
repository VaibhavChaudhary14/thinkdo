import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const MAX_BYTES = 25 * 1024 * 1024; // 25 MB limit
const ALLOWED_MIME_PREFIXES = [
  "image/",
  "application/pdf",
  "text/",
  "application/vnd.openxmlformats-officedocument",
  "application/msword",
  "application/vnd.ms-excel",
  "application/zip",
  "application/json",
];

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "attachment";
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: profile } = await supabase
    .from("users")
    .select("id, team_id, is_active")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const formData = await request.formData();
  const file = formData.get("file") as File | null;
  const projectId = String(formData.get("project_id") ?? "");
  const taskIdRaw = formData.get("task_id");
  const taskId = taskIdRaw ? String(taskIdRaw) : null;

  if (!file || !projectId) {
    return NextResponse.json({ error: "File and project_id are required." }, { status: 400 });
  }
  if (file.size === 0 || file.size > MAX_BYTES) {
    return NextResponse.json({ error: "File must be between 1 byte and 25 MB." }, { status: 400 });
  }

  const mimeAllowed = ALLOWED_MIME_PREFIXES.some((prefix) => file.type.startsWith(prefix));
  if (file.type && !mimeAllowed) {
    return NextResponse.json({ error: "Unsupported file type." }, { status: 400 });
  }

  const { data: project } = await supabase
    .from("projects")
    .select("id, team_id")
    .eq("id", projectId)
    .eq("team_id", profile.team_id)
    .maybeSingle();

  if (!project) {
    return NextResponse.json({ error: "Project not found in workspace." }, { status: 404 });
  }

  const safeName = sanitizeFileName(file.name);
  const scope = taskId || "project";
  const storagePath = `${profile.team_id}/${projectId}/${scope}/${Date.now()}-${safeName}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  const { error: uploadErr } = await supabase.storage
    .from("attachments")
    .upload(storagePath, buffer, {
      contentType: file.type || "application/octet-stream",
      upsert: false,
    });

  if (uploadErr) {
    return NextResponse.json({ error: uploadErr.message }, { status: 500 });
  }

  const { data: row, error: dbErr } = await supabase
    .from("task_attachments")
    .insert({
      team_id: profile.team_id,
      project_id: projectId,
      task_id: taskId,
      uploaded_by: profile.id,
      file_name: file.name,
      file_size: file.size,
      mime_type: file.type || "application/octet-stream",
      storage_path: storagePath,
    })
    .select("*")
    .single();

  if (dbErr) {
    await supabase.storage.from("attachments").remove([storagePath]);
    return NextResponse.json({ error: dbErr.message }, { status: 500 });
  }

  await supabase.from("activity_logs").insert({
    team_id: profile.team_id,
    project_id: projectId,
    task_id: taskId,
    actor_id: profile.id,
    action: "uploaded_attachment",
    entity_type: "attachment",
    entity_id: row.id,
    new_value: file.name,
  });

  return NextResponse.json({ ok: true, attachment: row }, { status: 201 });
}
