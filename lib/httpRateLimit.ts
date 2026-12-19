import { NextResponse } from "next/server";
import type { RateLimitResult } from "@/lib/rateLimit";

export function tooManyRequests(result: RateLimitResult) {
  return NextResponse.json(
    { success: false, error: "Too many requests. Please slow down and try again shortly." },
    {
      status: 429,
      headers: { "Retry-After": String(result.retryAfterSeconds) },
    }
  );
}
