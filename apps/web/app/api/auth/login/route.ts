import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";

import {
  AUTH_SESSION_PERSISTENCE_COOKIE,
  persistenceMarkerCookieOptions,
  type SessionPersistence,
} from "@/lib/auth/session-cookies";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
  rememberMe: z.boolean(),
});

const failedAttempts = new Map<string, { count: number; retryAt: number }>();
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

function getAttemptKey(request: Request, email: string) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || request.headers.get("x-real-ip") || "unknown";
  return `${ip}:${email.toLowerCase()}`;
}

function removeExpiredAttempts(now: number) {
  for (const [key, attempt] of failedAttempts) {
    if (attempt.retryAt > 0 && attempt.retryAt <= now) failedAttempts.delete(key);
  }
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Please enter your email and password." }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Please enter your email and password." }, { status: 400 });
  }

  try {
    const attemptKey = getAttemptKey(request, parsed.data.email);
    const now = Date.now();
    removeExpiredAttempts(now);
    const attempt = failedAttempts.get(attemptKey);
    if (attempt && attempt.retryAt > now) {
      return NextResponse.json(
        { error: "Too many sign-in attempts. Try again in 15 minutes." },
        { status: 429, headers: { "Retry-After": String(Math.ceil((attempt.retryAt - now) / 1000)) } },
      );
    }
    const sessionPersistence: SessionPersistence = parsed.data.rememberMe ? "30-days" : "session";
    const supabase = await createSupabaseServerClient({ sessionPersistence });
    const { error } = await supabase.auth.signInWithPassword({
      email: parsed.data.email,
      password: parsed.data.password,
    });

    if (error) {
      const current = failedAttempts.get(attemptKey);
      const count = (current?.count ?? 0) + 1;
      failedAttempts.set(attemptKey, {
        count,
        retryAt: count >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_MS : 0,
      });
      if (count >= MAX_FAILED_ATTEMPTS) {
        return NextResponse.json(
          { error: "Too many sign-in attempts. Try again in 15 minutes." },
          { status: 429, headers: { "Retry-After": String(LOCKOUT_MS / 1000) } },
        );
      }
      return NextResponse.json({ error: "The email or password was not recognised." }, { status: 401 });
    }
    failedAttempts.delete(attemptKey);

    const cookieStore = await cookies();
    cookieStore.set(
      AUTH_SESSION_PERSISTENCE_COOKIE,
      sessionPersistence,
      persistenceMarkerCookieOptions(sessionPersistence, new URL(request.url).protocol === "https:"),
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("EMAIL SIGN-IN ERROR", error);
    return NextResponse.json(
      { error: "We could not complete sign-in. Check your connection and try again." },
      { status: 500 },
    );
  }
}
