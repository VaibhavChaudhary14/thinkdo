import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { USERNAME_REGEX, usernameToEmail } from "@/lib/utils";

const registerSchema = z.object({
  full_name: z.string().trim().min(2, "Full name is required.").max(120),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      USERNAME_REGEX,
      "Username must be 3-32 characters (lowercase letters, numbers, dot, underscore, hyphen)."
    ),
  password: z.string().min(8, "Password must be at least 8 characters."),
  whatsapp_number: z.string().trim().optional(),
  workspace_mode: z.enum(["create", "join"]).default("create"),
  workspace_name: z.string().trim().max(120).optional(),
  workspace_code: z.string().trim().toLowerCase().max(80).optional(),
});

// Rate limit: 6 registrations per 10 minutes per IP
const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 6;
const attemptMap = new Map<string, number[]>();

function isRateLimited(key: string): boolean {
  const now = Date.now();
  const entries = (attemptMap.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (entries.length >= MAX_ATTEMPTS) {
    attemptMap.set(key, entries);
    return true;
  }
  entries.push(now);
  attemptMap.set(key, entries);
  return false;
}

export async function POST(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "local";

  if (isRateLimited(ip)) {
    return NextResponse.json(
      { error: "Too many signup attempts. Please wait a few minutes." },
      { status: 429 }
    );
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const parsed = registerSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid signup details." },
      { status: 400 }
    );
  }

  const payload = parsed.data;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) {
    return NextResponse.json({ error: "Server configuration missing." }, { status: 500 });
  }

  const fnRes = await fetch(`${supabaseUrl}/functions/v1/register-account`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const fnData = (await fnRes.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    workspace_code?: string;
    role?: string;
  };

  if (!fnRes.ok) {
    return NextResponse.json(
      { error: fnData.error || "Could not create account." },
      { status: fnRes.status }
    );
  }

  // Sign the newly created user right into a session cookie
  const supabase = await createClient();
  const { error: signInErr } = await supabase.auth.signInWithPassword({
    email: usernameToEmail(payload.username),
    password: payload.password,
  });

  if (signInErr) {
    return NextResponse.json({
      ok: true,
      workspace_code: fnData.workspace_code,
      signedIn: false,
    });
  }

  return NextResponse.json({
    ok: true,
    workspace_code: fnData.workspace_code,
    role: fnData.role,
    signedIn: true,
  });
}
