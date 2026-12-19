import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { auth } from "@clerk/nextjs/server";
import { getClientIp, rateLimit } from "@/lib/rateLimit";
import { tooManyRequests } from "@/lib/httpRateLimit";
import { LIMITS, validateFeedback } from "@/lib/validation";

export async function POST(req: Request) {
  try {
    const { userId } = await auth();

    const identity = userId ? `user:${userId}` : `ip:${getClientIp(req)}`;
    const limit = rateLimit(
      `feedback:${identity}`,
      LIMITS.feedbackPerWindow,
      10 * 60_000
    );
    if (!limit.success) {
      return tooManyRequests(limit);
    }

    const body = await req.json();
    const result = validateFeedback(body);

    if (!result.ok) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: 400 }
      );
    }

    const feedback = await prisma.feedback.create({
      data: {
        userId: userId || null,
        email: result.value.email,
        message: result.value.message,
        rating: result.value.rating,
      },
    });

    return NextResponse.json({ success: true, data: feedback }, { status: 201 });
  } catch (error) {
    console.error("Failed to submit feedback:", error);
    return NextResponse.json(
      { success: false, error: "Failed to submit feedback." },
      { status: 500 }
    );
  }
}
