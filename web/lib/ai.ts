import type { AIConfig, Platform } from "./types";

export interface RevisionNotesParams {
  problem: {
    questionId: string;
    title: string;
    titleSlug: string;
    difficulty: string;
    topicTags: { name: string }[];
  };
  code: string;
  language: string;
  platform?: Platform | string;
  aiConfig: AIConfig;
}

export interface HintParams {
  problem: {
    questionId: string;
    title: string;
    titleSlug: string;
    difficulty: string;
    topicTags?: { name: string }[];
  };
  code?: string;
  language?: string;
  verdict?: string;
  platform?: Platform | string;
  aiConfig: AIConfig;
}

export function detectProvider(apiKey: string, baseUrl?: string): string {
  const k = (apiKey || "").trim();
  if (k.startsWith("AIzaSy")) return "gemini";
  if (k.startsWith("gsk_")) return "groq";
  if (baseUrl?.includes("deepseek.com")) return "deepseek";
  if (k.startsWith("sk-")) return "openai";
  return "gemini";
}

export async function callAI(
  systemPrompt: string,
  userPrompt: string,
  config: AIConfig
): Promise<string> {
  const apiKey = config.apiKey?.trim();
  if (!apiKey) throw new Error("Missing AI API Key");

  let provider = (config.provider || "auto").toLowerCase();
  if (provider === "auto") {
    provider = detectProvider(apiKey, config.baseUrl);
  }

  // --- 1. Google Gemini ---
  if (provider === "gemini") {
    const model = config.model?.trim() || "gemini-1.5-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `${systemPrompt}\n\n---\n\n${userPrompt}`,
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: 2048,
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API error (${res.status}): ${errText}`);
    }

    const data = await res.json();
    const candidate = data.candidates?.[0];
    const text = candidate?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Gemini returned an empty response");
    return text.trim();
  }

  // --- 2. OpenAI / Groq / DeepSeek / Custom (OpenAI-compatible chat completions) ---
  let baseUrl = (config.baseUrl || "").trim().replace(/\/+$/, "");
  let defaultModel = "gpt-4o-mini";

  if (provider === "groq") {
    baseUrl = baseUrl || "https://api.groq.com/openai/v1";
    defaultModel = "llama-3.3-70b-versatile";
  } else if (provider === "deepseek") {
    baseUrl = baseUrl || "https://api.deepseek.com";
    defaultModel = "deepseek-chat";
  } else if (provider === "openai") {
    baseUrl = baseUrl || "https://api.openai.com/v1";
    defaultModel = "gpt-4o-mini";
  } else {
    // Custom / Open source Chinese models (e.g. Qwen, Moonshot, Ollama, OpenRouter)
    baseUrl = baseUrl || "https://api.openai.com/v1";
    defaultModel = config.model || "gpt-4o-mini";
  }

  const model = config.model?.trim() || defaultModel;
  const endpoint = `${baseUrl}/chat/completions`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.3,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`${provider.toUpperCase()} API error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error(`${provider} returned an empty response`);
  return content.trim();
}

/**
 * Generates comprehensive, interview-focused Revision Notes for a submitted problem.
 */
export async function generateRevisionNotes(params: RevisionNotesParams): Promise<string> {
  const { problem, code, language, platform = "leetcode", aiConfig } = params;
  const topics = problem.topicTags?.map((t) => t.name).join(", ") || "General";

  const systemPrompt = `You are an elite competitive programmer and technical interview coach.
Your task is to analyze the user's submitted solution, including their code structure and any comments they wrote, and generate a structured, high-yield Markdown Revision Note.

Format guidelines:
- Return ONLY clean GitHub Flavored Markdown (no markdown wrapper blocks like \`\`\`markdown ... \`\`\`).
- Write concise, deep technical insights.
- Point out specific patterns, optimal data structures, and edge cases.
- Address the user's comments and implementation nuances.`;

  const userPrompt = `Generate interview revision notes for the following solved problem:

# Problem: #${problem.questionId} ${problem.title}
- Platform: ${platform}
- Difficulty: ${problem.difficulty}
- Topic Tags: ${topics}
- Language: ${language}

## User's Submitted Code:
\`\`\`${language}
${code}
\`\`\`

Structure the revision notes with these sections:
# Revision Notes: #${problem.questionId} ${problem.title}

> **Platform:** ${platform.toUpperCase()} | **Difficulty:** ${problem.difficulty} | **Tags:** ${topics}

## 1. Core Intuition & Concept
- Explain the key idea that unlocks this problem. What pattern does this follow?

## 2. Approach & Code Walkthrough
- Step-by-step logic of how the solution works.
- Highlight specific techniques used in the user's code and what their comments indicate.

## 3. Complexity Analysis
- **Time Complexity:** O(...) with justification.
- **Space Complexity:** O(...) with justification.

## 4. Key Takeaways & Interview Checklist
- Quick mental cues to recognize this pattern in an interview.
- Edge cases to watch out for (e.g. empty inputs, negatives, boundaries, duplicates).
- Possible alternative approaches (e.g. brute force vs optimal).`;

  return callAI(systemPrompt, userPrompt, aiConfig);
}

/**
 * Generates a concise 2-4 sentence hint when a user's submission or test run fails.
 */
export async function generateHint(params: HintParams): Promise<string> {
  const { problem, code, language = "", verdict = "Wrong Answer", platform = "leetcode", aiConfig } = params;

  const systemPrompt = `You are a helpful coding mentor.
The user is working on a coding problem and their attempt resulted in: "${verdict}".
Your goal is to provide a brief, concise, and guiding hint (2 to 4 sentences).
IMPORTANT:
- DO NOT provide the full solution or full code.
- DO NOT spoil the answer.
- Highlight potential edge cases, off-by-one errors, state resets, or the missing algorithmic invariant that caused "${verdict}".`;

  const userPrompt = `Problem: #${problem.questionId} ${problem.title} (${problem.difficulty})
Platform: ${platform}
Verdict: ${verdict}
Language: ${language}

User's Code:
\`\`\`${language}
${code || "(No code provided)"}
\`\`\`

Give a brief and concise hint to help them debug and solve it:`;

  return callAI(systemPrompt, userPrompt, aiConfig);
}
