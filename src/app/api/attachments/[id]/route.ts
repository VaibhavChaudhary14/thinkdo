import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: attachment } = await supabase
    .from("task_attachments")
    .select("id, storage_path, file_name")
    .eq("id", id)
    .maybeSingle();

  if (!attachment) {
    return NextResponse.json({ error: "Attachment not found." }, { status: 404 });
  }

  const { data: signed, error } = await supabase.storage
    .from("attachments")
    .createSignedUrl(attachment.storage_path, 300, { download: attachment.file_name });

  if (error || !signed?.signedUrl) {
    return NextResponse.json({ error: "Failed to generate download link." }, { status: 500 });
  }

  return NextResponse.redirect(signed.signedUrl);
}
