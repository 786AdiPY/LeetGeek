import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUserByGithubId, getUserByExtensionToken, getRecentSubmissions, updateUserAIConfig } from "@/lib/db";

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
    "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, x-extension-token, Authorization",
    "Vary": "Origin",
  };
}

export async function OPTIONS(req: NextRequest) {
  const origin = req.headers.get("origin");
  return new NextResponse(null, { status: 200, headers: corsHeaders(origin) });
}

export async function GET(req: NextRequest) {
  const origin = req.headers.get("origin");
  const CORS = corsHeaders(origin);

  // Allow auth either via NextAuth session or extension token header
  const token = req.headers.get("x-extension-token");
  let user = null;

  if (token) {
    user = await getUserByExtensionToken(token);
  } else {
    const session = await getServerSession(authOptions);
    if (session?.githubId) {
      user = await getUserByGithubId(session.githubId);
    }
  }

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: CORS });
  }

  const submissions = await getRecentSubmissions(user.id);

  return NextResponse.json(
    {
      user: {
        username: user.github_username,
        extensionToken: user.extension_token,
        repo:
          user.target_repo_owner && user.target_repo_name
            ? `${user.target_repo_owner}/${user.target_repo_name}`
            : null,
        aiConfig: {
          provider: user.ai_provider || "gemini",
          hasKey: !!user.ai_api_key,
          keyMasked: user.ai_api_key ? `${user.ai_api_key.slice(0, 4)}...${user.ai_api_key.slice(-4)}` : null,
          model: user.ai_model || "",
          baseUrl: user.ai_base_url || "",
        },
      },
      submissions,
    },
    { headers: CORS }
  );
}

export async function POST(req: NextRequest) {
  return handleUpdate(req);
}

export async function PATCH(req: NextRequest) {
  return handleUpdate(req);
}

async function handleUpdate(req: NextRequest) {
  const origin = req.headers.get("origin");
  const CORS = corsHeaders(origin);

  const token = req.headers.get("x-extension-token");
  let user = null;

  if (token) {
    user = await getUserByExtensionToken(token);
  } else {
    const session = await getServerSession(authOptions);
    if (session?.githubId) {
      user = await getUserByGithubId(session.githubId);
    }
  }

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: CORS });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400, headers: CORS });
  }

  const { ai_provider, ai_api_key, ai_model, ai_base_url } = body;

  try {
    const updateData: any = {};
    if (ai_provider !== undefined) updateData.ai_provider = ai_provider;
    if (ai_api_key !== undefined) updateData.ai_api_key = ai_api_key;
    if (ai_model !== undefined) updateData.ai_model = ai_model;
    if (ai_base_url !== undefined) updateData.ai_base_url = ai_base_url;

    await updateUserAIConfig(user.id, updateData);
    return NextResponse.json({ ok: true, message: "AI settings saved successfully." }, { headers: CORS });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `Failed to save AI settings: ${msg}` }, { status: 500, headers: CORS });
  }
}
