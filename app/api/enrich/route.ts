import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { auth } from "@clerk/nextjs/server";
import { rateLimit } from "@/lib/rateLimit";
import { tooManyRequests } from "@/lib/httpRateLimit";
import { validateEnrichLabel } from "@/lib/validation";

const ai = new GoogleGenAI({
  apiKey: process.env.GOOGLE_API_KEY!,
});

const FALLBACK = { icon: "Server", color: "#64748b" };

export async function POST(request: Request) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const limit = rateLimit(`enrich:${userId}`, 120, 60_000);
    if (!limit.success) {
      return tooManyRequests(limit);
    }

    const body = await request.json();
    const labelResult = validateEnrichLabel(body?.label);

    if (!labelResult.ok) {
      return NextResponse.json(FALLBACK, { status: 200 });
    }

    const label = labelResult.value;

    const isDb = ["redis", "mongo", "postgres", "mysql", "sql"].some(k =>
      label.toLowerCase().includes(k)
    );

    if (!process.env.GOOGLE_API_KEY) {
      return NextResponse.json({
        icon: isDb ? "Database" : "Server",
        color: isDb ? "#3b82f6" : "#64748b",
      });
    }

    const prompt = `
You are a UI design expert. Map the tech term ${JSON.stringify(label)} to a Lucide React icon name and a HEX color.
      
      CRITICAL VOCABULARY (Use these EXACT names):
      - Databases -> "Database"
      - Messaging/Kafka/Queues -> "MessageSquare"
      - Mobile/Phone -> "Smartphone"
      - Web/Browser -> "Globe"
      - AI/Bot -> "Bot"
      - Code/Python/JS -> "Code2"
      - Container/Docker -> "Box"
      - Storage/S3 -> "HardDrive"
      - Server/Nginx -> "Server"
      - Security/Firewall -> "Shield"
      - User/Client -> "User"
      - Analytics/Chart -> "BarChart"

      Rules:
      1. If the term fits one of these categories, use the EXACT name above.
      2. If it is unique (like "Wifi"), use the best Lucide match.
      3. Return valid JSON: { "icon": "String", "color": "#Hex" }
`.trim();

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
    });

    const text = response.text?.trim();

    if (!text) {
      throw new Error("Empty Gemini response");
    }

    const data = JSON.parse(text);

    const validIcon = typeof data?.icon === "string" && /^[A-Za-z0-9]{1,40}$/.test(data.icon);
    const validColor = typeof data?.color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(data.color);

    if (!validIcon || !validColor) {
      throw new Error("Invalid JSON shape");
    }

    return NextResponse.json({ icon: data.icon, color: data.color });
  } catch (error) {
    console.error("ENRICH ERROR:", error);

    return NextResponse.json(FALLBACK);
  }
}
