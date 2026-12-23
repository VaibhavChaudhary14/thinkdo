import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const { searchParams } = new URL(request.url);
  const inline = searchParams.get("inline") === "1";
  const format = searchParams.get("format");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: attachment } = await supabase
    .from("task_attachments")
    .select("id, storage_path, file_name, mime_type, file_size")
    .eq("id", id)
    .maybeSingle();

  if (!attachment) {
    return NextResponse.json({ error: "Attachment not found." }, { status: 404 });
  }

  // Return a JSON signed URL or inline preview metadata for the in-app file viewer
  if (format === "json") {
    const { data: signed, error } = await supabase.storage
      .from("attachments")
      .createSignedUrl(attachment.storage_path, 600);
    if (error || !signed?.signedUrl) {
      return NextResponse.json({ error: "Failed to generate preview link." }, { status: 500 });
    }
    return NextResponse.json({
      id: attachment.id,
      file_name: attachment.file_name,
      mime_type: attachment.mime_type,
      file_size: attachment.file_size,
      url: signed.signedUrl,
    });
  }

  const { data: signed, error } = await supabase.storage
    .from("attachments")
    .createSignedUrl(
      attachment.storage_path,
      300,
      inline ? undefined : { download: attachment.file_name }
    );

  if (error || !signed?.signedUrl) {
    return NextResponse.json({ error: "Failed to generate file link." }, { status: 500 });
  }

  return NextResponse.redirect(signed.signedUrl);
}
