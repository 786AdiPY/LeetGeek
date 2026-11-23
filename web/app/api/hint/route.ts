import { NextRequest, NextResponse } from "next/server";
import { getUserByExtensionToken } from "@/lib/db";
import { generateHint } from "@/lib/ai";
import type { AIConfig } from "@/lib/types";

const ALLOWED_ORIGINS = new Set([
  "https://leetcode.com",
  "https://www.geeksforgeeks.org",
  "https://www.codechef.com",
  "https://codeforces.com",
  "https://www.hackerrank.com",
  "https://leet-geek.vercel.app",
]);

function corsHeaders(origin: string | null) {
  const allowed =
    origin &&
    (ALLOWED_ORIGINS.has(origin) ||
      origin.startsWith("chrome-extension://") ||
      origin.startsWith("moz-extension://"))
      ? origin
      : "*";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, x-extension-token, Authorization",
    "Vary": "Origin",
  };
}

export async function OPTIONS(req: NextRequest) {
  const origin = req.headers.get("origin");
  return new NextResponse(null, { status: 200, headers: corsHeaders(origin) });
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  const CORS = corsHeaders(origin);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400, headers: CORS });
  }

  const { problem, code, language, verdict, platform = "leetcode", aiConfig } = body;
  if (!problem?.title) {
    return NextResponse.json({ error: "Missing problem title" }, { status: 400, headers: CORS });
  }

  // Determine which AI config to use
  let effectiveConfig: AIConfig | null = null;

  if (aiConfig?.apiKey) {
    effectiveConfig = aiConfig;
  } else {
    const token = req.headers.get("x-extension-token");
    if (token) {
      const user = await getUserByExtensionToken(token);
      if (user?.ai_api_key) {
        effectiveConfig = {
          provider: user.ai_provider || "gemini",
          apiKey: user.ai_api_key,
          model: user.ai_model || undefined,
          baseUrl: user.ai_base_url || undefined,
        };
      }
    }
  }

  // System fallback if user hasn't configured an AI key yet
  if (!effectiveConfig && process.env.GEMINI_API_KEY) {
    effectiveConfig = {
      provider: "gemini",
      apiKey: process.env.GEMINI_API_KEY,
      model: "gemini-1.5-flash",
    };
  }

  if (!effectiveConfig) {
    return NextResponse.json(
      {
        error: "No AI API Key configured. Please add your Gemini, OpenAI, or Groq API key in the LeetGeek dashboard or extension popup to get AI hints.",
        needsKey: true,
      },
      { status: 400, headers: CORS }
    );
  }

  try {
    const hint = await generateHint({
      problem: {
        questionId: problem.questionId || "",
        title: problem.title,
        titleSlug: problem.titleSlug || "",
        difficulty: problem.difficulty || "Medium",
        topicTags: problem.topicTags || [],
      },
      code: code || "",
      language: language || "",
      verdict: verdict || "Failed",
      platform,
      aiConfig: effectiveConfig,
    });

    return NextResponse.json({ hint, provider: effectiveConfig.provider }, { headers: CORS });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[LeetGeek] Hint generation error:", message);
    return NextResponse.json({ error: `AI hint generation failed: ${message}` }, { status: 502, headers: CORS });
  }
}
