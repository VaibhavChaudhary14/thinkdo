import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { USERNAME_REGEX, usernameToEmail } from "@/lib/utils";

const loginSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(USERNAME_REGEX, "Enter a valid username (3-32 letters, numbers, ., _, -)."),
  password: z.string().min(1, "Password is required."),
});

// Sliding-window rate limit (10 attempts per 5 minutes per IP+username)
const WINDOW_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 10;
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

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid credentials." },
      { status: 400 }
    );
  }

  const { username, password } = parsed.data;
  const rateKey = `${ip}:${username}`;
  if (isRateLimited(rateKey)) {
    return NextResponse.json(
      { error: "Too many login attempts. Please wait 5 minutes and try again." },
      { status: 429 }
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: usernameToEmail(username),
    password,
  });

  if (error || !data.user) {
    return NextResponse.json(
      { error: "Incorrect username or password." },
      { status: 401 }
    );
  }

  const { data: profile } = await supabase
    .from("users")
    .select("id, is_active")
    .eq("id", data.user.id)
    .maybeSingle();

  if (!profile || !profile.is_active) {
    await supabase.auth.signOut();
    return NextResponse.json(
      { error: "This account has been deactivated. Contact your workspace admin." },
      { status: 403 }
    );
  }

  // Clear attempts on success and record last login timestamp
  attemptMap.delete(rateKey);
  await supabase
    .from("users")
    .update({ last_login_at: new Date().toISOString() })
    .eq("id", data.user.id);

  return NextResponse.json({ ok: true });
}
