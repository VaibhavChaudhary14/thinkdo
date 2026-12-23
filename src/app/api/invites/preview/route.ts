import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const token = (searchParams.get("token") || "").trim();
  if (!token) {
    return NextResponse.json({ valid: false, error: "Missing invite token." }, { status: 400 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) {
    return NextResponse.json({ valid: false, error: "Server configuration missing." }, { status: 500 });
  }

  const res = await fetch(
    `${supabaseUrl}/functions/v1/register-account?invite=${encodeURIComponent(token)}`,
    { cache: "no-store" }
  );
  const data = (await res.json().catch(() => ({}))) as {
    valid?: boolean;
    workspace_name?: string;
    role?: string;
    error?: string;
  };

  return NextResponse.json(data, { status: res.status });
}
