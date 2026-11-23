// LeetSync — content script (runs on leetcode.com/problems/*)
const BACKEND = "https://leet-geek.vercel.app";

console.log('[LeetGeek] Content script loaded');

// Mark this platform as "seen" so the dashboard can show it as connected.
try { chrome.storage.local.get(['lg_seen'], (r) => { const s = r.lg_seen || {}; if (!s.leetcode) { s.leetcode = true; chrome.storage.local.set({ lg_seen: s }); } }); } catch {}

// Inject page-context script to intercept fetch/XHR
const injected = document.createElement("script");
injected.src = chrome.runtime.getURL("inject.js");
(document.head ?? document.documentElement).appendChild(injected);
injected.onload = () => { console.log('[LeetGeek] inject.js injected'); injected.remove(); };

// --- Primary: event from inject.js ---
window.addEventListener("__leetsync_accepted", async (e) => {
  console.log('[LeetGeek] Accepted event received', e.detail.submissionId);
  document.getElementById("__leetgeek_toast")?.remove(); // clear any "stuck?" hint
  await handleAccepted(e.detail.submissionId, e.detail.code, e.detail.lang);
});

// --- Wrong submission: suggest a video solution (free YouTube search) ---
let _wrongToastAt = 0;

// Reset debounce when user clicks Submit or Run in the editor
document.addEventListener("click", (e) => {
  const btn = e.target.closest('[data-e2e-locator="console-submit-button"], [data-e2e-locator="console-run-button"], button');
  if (btn) {
    const text = (btn.textContent || "").toLowerCase();
    if (text.includes("submit") || text.includes("run")) {
      _wrongToastAt = 0;
    }
  }
}, true);

// Allow popup to query current problem or trigger video suggestion
chrome.runtime?.onMessage?.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "GET_PROBLEM_INFO") {
    sendResponse({
      title: currentProblemTitle(),
      platform: "leetcode",
    });
  } else if (msg?.type === "SHOW_VIDEO_SUGGESTION") {
    showVideoSuggestion(msg.status || "Solution Help");
    sendResponse({ ok: true });
  }
});

let _lastFailedCode = null;
let _lastFailedLang = null;

window.addEventListener("__leetgeek_wrong", (e) => {
  if (e.detail?.code) _lastFailedCode = e.detail.code;
  if (e.detail?.lang) _lastFailedLang = e.detail.lang;
  const now = Date.now();
  if (now - _wrongToastAt < 10000) return; // 10s debounce repeated fails
  _wrongToastAt = now;
  showVideoSuggestion(e.detail?.status, "leetcode", _lastFailedCode, _lastFailedLang);
});

function getPageCode() {
  if (_lastFailedCode) return _lastFailedCode;
  try {
    const lines = document.querySelectorAll('.monaco-editor .view-line');
    if (lines && lines.length > 0) {
      return Array.from(lines).map((l) => l.textContent).join('\n');
    }
  } catch {}
  try {
    const ta = document.querySelector('textarea.monaco-mouse-cursor-text, textarea[name="code"], textarea');
    if (ta?.value) return ta.value;
  } catch {}
  return "";
}

function currentProblemTitle() {
  // 1. Try URL slug first (most reliable on modern SPA)
  const slugMatch = location.pathname.match(/\/problems\/([^/?#]+)/);
  const slugTitle = slugMatch?.[1] ? slugMatch[1].replace(/-/g, " ") : "";

  // 2. Try DOM problem title
  for (const sel of [
    '[data-cy="question-title"]',
    'div[class*="text-title-large"]',
    '.text-title-large',
    'div[class*="title__"]',
  ]) {
    const el = document.querySelector(sel);
    const text = el?.textContent?.trim();
    if (text && text.length > 1 && text.length < 100) {
      // Strip leading number if present (e.g. "1. Two Sum" -> "Two Sum")
      return text.replace(/^\d+\.\s*/, "");
    }
  }

  // 3. Document title (clean out LeetCode branding and generic page titles)
  const dt = (document.title || "").trim();
  if (dt && !/^leetcode/i.test(dt) && !/^problems\s*-/i.test(dt)) {
    const cleaned = dt.replace(/\s*-\s*LeetCode.*$/i, "").replace(/^\d+\.\s*/, "").trim();
    if (cleaned && !/^problems$/i.test(cleaned) && !/^leetcode$/i.test(cleaned)) {
      return cleaned;
    }
  }

  // 4. Return slug title as reliable fallback
  return slugTitle || "";
}

async function fetchYouTubeVideo(title, platformName) {
  try {
    const bgRes = await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "FETCH_YOUTUBE", title, platform: platformName }, (res) => {
        if (chrome.runtime.lastError) resolve(null);
        else resolve(res);
      });
    });
    if (bgRes?.ok && bgRes.data?.videos?.[0]) {
      return bgRes.data.videos[0];
    }
  } catch {}

  // Direct fetch fallback
  try {
    const res = await fetch(`${BACKEND}/api/youtube?q=${encodeURIComponent(title)}&platform=${platformName}`);
    if (res.ok) {
      const data = await res.json();
      return data.videos?.[0] || null;
    }
  } catch {}
  return null;
}

async function showVideoSuggestion(status, platformName = "leetcode", failedCode = null, failedLang = null) {
  const prefs = await new Promise((resolve) => {
    try {
      chrome.storage.sync.get(["enableAiHints", "enableVideoSolutions"], (r) => {
        resolve({
          enableAiHints: r?.enableAiHints !== false,
          enableVideoSolutions: r?.enableVideoSolutions !== false,
        });
      });
    } catch {
      resolve({ enableAiHints: true, enableVideoSolutions: true });
    }
  });

  if (!prefs.enableAiHints && !prefs.enableVideoSolutions) return;

  const title = currentProblemTitle();
  if (!title) return;
  document.getElementById("__leetgeek_toast")?.remove();

  const box = document.createElement("div");
  box.id = "__leetgeek_toast";
  box.style.cssText =
    "position:fixed;top:20px;right:20px;z-index:2147483647;width:320px;" +
    "background:#1e1e24;color:#f3f4f6;border:1px solid rgba(255,255,255,.14);" +
    "border-radius:14px;box-shadow:0 16px 36px rgba(0,0,0,.5);padding:14px;overflow:hidden;" +
    "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:13px;line-height:1.4;";

  const head = document.createElement("div");
  head.style.cssText = "display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;";
  const brand = document.createElement("span");
  brand.textContent = "⚡ LeetGeek Help";
  brand.style.cssText = "font-weight:700;font-size:12px;color:#f97316;letter-spacing:.3px;";
  const close = document.createElement("button");
  close.textContent = "×";
  close.setAttribute("aria-label", "Dismiss");
  close.style.cssText = "border:0;background:transparent;cursor:pointer;font-size:18px;line-height:1;color:#9ca3af;padding:0 2px;";
  close.onclick = () => {
    box.remove();
    _wrongToastAt = 0;
  };
  head.appendChild(brand);
  head.appendChild(close);

  const msg = document.createElement("div");
  msg.textContent = `${status || "Not accepted"} — stuck on this problem?`;
  msg.style.cssText = "font-weight:600;font-size:12px;color:#d1d5db;margin-bottom:10px;";

  box.appendChild(head);
  box.appendChild(msg);

  let dismissTimer = setTimeout(() => box.remove(), 25000); // auto-dismiss

  // AI Hint Action Bar
  if (prefs.enableAiHints) {
    const hintSection = document.createElement("div");
    hintSection.style.cssText = "margin-bottom:10px;";

    const hintBtn = document.createElement("button");
    hintBtn.type = "button";
    hintBtn.innerHTML = "💡 Get AI Hint";
    hintBtn.style.cssText =
      "width:100%;padding:8px 12px;background:rgba(249,115,22,0.15);border:1px solid rgba(249,115,22,0.35);" +
      "border-radius:8px;color:#fb923c;font-weight:600;font-size:12px;cursor:pointer;display:flex;" +
      "align-items:center;justify-content:center;gap:6px;transition:all .15s ease;";
    hintBtn.onmouseenter = () => { hintBtn.style.background = "rgba(249,115,22,0.25)"; };
    hintBtn.onmouseleave = () => { hintBtn.style.background = "rgba(249,115,22,0.15)"; };

    const hintResult = document.createElement("div");
    hintResult.style.cssText =
      "display:none;margin-top:8px;padding:10px;background:rgba(255,255,255,0.06);border-radius:8px;" +
      "border-left:3px solid #f97316;font-size:12px;line-height:1.45;color:#e5e7eb;max-height:160px;overflow-y:auto;";

    hintBtn.onclick = async () => {
      clearTimeout(dismissTimer);
      hintBtn.disabled = true;
      hintBtn.innerHTML = "⏳ Generating hint...";
      hintBtn.style.opacity = "0.75";

      const code = failedCode || getPageCode();
      const token = await getToken();

      try {
        const hintRes = await new Promise((resolve) => {
          chrome.runtime.sendMessage(
            {
              type: "GET_AI_HINT",
              token,
              problem: { title },
              code,
              language: failedLang || "unknown",
              verdict: status || "Failed",
              platform: platformName,
            },
            (res) => {
              if (chrome.runtime.lastError) resolve(null);
              else resolve(res);
            }
          );
        });

        if (hintRes?.ok && hintRes.hint) {
          hintBtn.style.display = "none";
          hintResult.style.display = "block";
          hintResult.innerHTML = `<div style="font-weight:700;color:#fb923c;margin-bottom:4px;font-size:11px;text-transform:uppercase;">💡 Hint</div>${hintRes.hint.replace(/\n/g, '<br/>')}`;
        } else if (hintRes?.needsKey) {
          hintBtn.style.display = "none";
          hintResult.style.display = "block";
          hintResult.style.borderLeftColor = "#f97316";
          hintResult.innerHTML = `
            <div style="font-weight:700;color:#fb923c;margin-bottom:4px;font-size:11px;">🔑 AI API KEY REQUIRED</div>
            <div style="font-size:11px;color:#d1d5db;margin-bottom:6px;">Paste your Gemini, OpenAI, or Groq key to activate hints:</div>
            <div style="display:flex;gap:4px;">
              <input type="password" id="__leetgeek_k" placeholder="Paste API key" style="flex:1;padding:5px 8px;font-size:11px;border-radius:6px;border:1px solid rgba(255,255,255,0.25);background:#111827;color:#fff;outline:none;" />
              <button id="__leetgeek_kb" type="button" style="padding:5px 10px;font-size:11px;border-radius:6px;border:none;background:#f97316;color:#fff;font-weight:700;cursor:pointer;">Save & Hint</button>
            </div>
          `;
          const kInp = hintResult.querySelector('#__leetgeek_k');
          const kBtn = hintResult.querySelector('#__leetgeek_kb');
          if (kInp && kBtn) {
            kInp.focus();
            kBtn.onclick = () => {
              const val = kInp.value.trim();
              if (!val) return;
              chrome.storage.sync.set({ aiApiKey: val, enableAiHints: true }, () => {
                hintBtn.style.display = "flex";
                hintBtn.click();
              });
            };
          }
        } else {
          hintBtn.disabled = false;
          hintBtn.style.opacity = "1";
          hintBtn.innerHTML = "💡 Retry AI Hint";
          hintResult.style.display = "block";
          hintResult.textContent = hintRes?.error || "Could not generate hint. Please try again.";
        }
      } catch (err) {
        hintBtn.disabled = false;
        hintBtn.style.opacity = "1";
        hintBtn.innerHTML = "💡 Retry AI Hint";
        hintResult.style.display = "block";
        hintResult.textContent = "Network error getting hint.";
      }
    };

    hintSection.appendChild(hintBtn);
    hintSection.appendChild(hintResult);
    box.appendChild(hintSection);
  }

  // Video Solution Section
  if (prefs.enableVideoSolutions) {
    const contentArea = document.createElement("div");
    contentArea.textContent = "Loading solution video...";
    contentArea.style.cssText = "font-size:12px;color:#9ca3af;";
    box.appendChild(contentArea);

    (document.body || document.documentElement).appendChild(box);

    const video = await fetchYouTubeVideo(title, platformName);
    if (video) {
      contentArea.innerHTML = "";

      if (video.thumbnail) {
        const imgWrap = document.createElement("div");
        imgWrap.style.cssText = "position:relative;width:100%;height:130px;border-radius:8px;overflow:hidden;margin-bottom:8px;background:#000;";
        const img = document.createElement("img");
        img.src = video.thumbnail;
        img.alt = video.title;
        img.style.cssText = "width:100%;height:100%;object-fit:cover;";
        img.onerror = () => { imgWrap.remove(); };
        imgWrap.appendChild(img);
        contentArea.appendChild(imgWrap);
      }

      const videoTitle = document.createElement("div");
      videoTitle.textContent = video.title;
      videoTitle.style.cssText = "font-weight:600;font-size:12px;color:#f9fafb;margin-bottom:4px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;";

      const channel = document.createElement("div");
      channel.textContent = `📺 ${video.channelTitle}`;
      channel.style.cssText = "font-size:11px;color:#9ca3af;margin-bottom:8px;";

      const link = document.createElement("a");
      link.href = video.url;
      link.target = "_blank";
      link.rel = "noreferrer";
      link.textContent = "▶ Watch Solution on YouTube";
      link.style.cssText =
        "display:flex;align-items:center;justify-content:center;gap:6px;text-decoration:none;font-weight:600;font-size:12px;" +
        "background:#f97316;color:#ffffff;padding:8px 12px;border-radius:8px;transition:background .2s;";

      contentArea.appendChild(videoTitle);
      contentArea.appendChild(channel);
      contentArea.appendChild(link);
      return;
    }

    // Fallback link if video fetch fails
    const fallbackUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(title + " " + platformName + " solution")}`;
    contentArea.innerHTML = "";
    const link = document.createElement("a");
    link.href = fallbackUrl;
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = "▶ Search Solutions on YouTube";
    link.style.cssText =
      "display:inline-flex;align-items:center;gap:6px;text-decoration:none;font-weight:600;font-size:12px;" +
      "background:#f97316;color:#ffffff;padding:8px 12px;border-radius:8px;";
    contentArea.appendChild(link);
    return;
  }

  (document.body || document.documentElement).appendChild(box);
}

// --- Fallback: DOM mutation observer ---
let domHandled = false;
let domTimer = null;

const observer = new MutationObserver(() => {
  if (domTimer) clearTimeout(domTimer);
  domTimer = setTimeout(() => { checkDomForAccepted(); checkDomForWrong(); }, 800);
});
observer.observe(document.body, { childList: true, subtree: true, characterData: true });

// Suggest a video when the result banner shows a failed verdict — driven by the
// DOM so it works regardless of which network path the LeetCode UI uses.
const FAIL_VERDICTS = [
  "Wrong Answer", "Compile Error", "Time Limit Exceeded",
  "Runtime Error", "Memory Limit Exceeded", "Output Limit Exceeded",
];

function findWrongVerdict() {
  const selectors = [
    '[data-e2e-locator="submission-result"]',
    '[data-e2e-locator="console-result"]',
    '[data-e2e-locator="runcode-result"]',
    '[class*="submission-result"]',
    '[class*="result-state"]',
    '[class*="text-red"]',
    '[class*="text-rose"]',
    '[class*="text-error"]',
  ];
  for (const sel of selectors) {
    try {
      const elements = document.querySelectorAll(sel);
      for (const el of elements) {
        const txt = el.textContent?.trim() || "";
        if (!txt || txt === "Accepted") continue;
        const verdict = FAIL_VERDICTS.find((v) => txt.includes(v));
        if (verdict) return verdict;
      }
    } catch {}
  }

  // Also check result / console tab panels
  const panels = document.querySelectorAll('[class*="console"], [class*="result"], [data-layout-path*="result"], [role="tabpanel"]');
  for (const panel of panels) {
    const txt = panel.textContent || "";
    if (txt.includes("Accepted")) continue;
    const verdict = FAIL_VERDICTS.find((v) => txt.includes(v));
    if (verdict) return verdict;
  }

  return null;
}

function checkDomForWrong() {
  const verdict = findWrongVerdict();
  if (!verdict) return;
  const now = Date.now();
  if (now - _wrongToastAt < 10000) return; // 10s debounce
  _wrongToastAt = now;
  showVideoSuggestion(verdict, "leetcode", _lastFailedCode || getPageCode(), _lastFailedLang);
}

async function checkDomForAccepted() {
  if (domHandled) return;
  const accepted = findAcceptedElement();
  if (!accepted) return;

  domHandled = true;
  setTimeout(() => { domHandled = false; }, 15000); // reset after 15s

  console.log('[LeetGeek] DOM fallback: Accepted detected');

  // Get slug from URL, fetch latest AC submission for this problem
  const slug = location.pathname.split("/problems/")[1]?.replace(/\/$/, "").split("/")[0];
  if (!slug) return;

  const sub = await getLatestACForProblem(slug);
  if (!sub) { console.warn('[LeetGeek] Could not find submission ID from DOM fallback'); return; }

  await handleAccepted(sub.id);
}

function findAcceptedElement() {
  // Only the official submission-result banner — matching any "Accepted" text on
  // the page gives false positives (acceptance rate, submission history, filters),
  // which is what fired on a Compile Error.
  const el = document.querySelector('[data-e2e-locator="submission-result"]');
  return el && el.textContent?.trim() === "Accepted" ? el : null;
}

async function getLatestACForProblem(slug) {
  // Uses authenticated session (same origin) — no username needed
  const query = `
    query submissionList($questionSlug: String!) {
      submissionList(offset: 0, limit: 5, questionSlug: $questionSlug) {
        submissions { id statusDisplay }
      }
    }
  `;
  try {
    const resp = await fetch("https://leetcode.com/graphql/", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-csrftoken": getCsrf() },
      body: JSON.stringify({ query, variables: { questionSlug: slug } }),
    });
    const json = await resp.json();
    const subs = json?.data?.submissionList?.submissions ?? [];
    return subs.find((s) => s.statusDisplay === "Accepted") ?? null;
  } catch (err) {
    console.error('[LeetGeek] submissionList error:', err);
    return null;
  }
}

// --- Shared logic ---
async function handleAccepted(submissionId) {
  const token = await getToken();
  if (!token) { console.warn('[LeetGeek] No token. Open popup and paste token.'); return; }

  const detail = await fetchSubmissionDetail(submissionId);
  if (!detail) { console.error('[LeetGeek] Could not fetch submission detail'); return; }

  await syncToBackend(token, submissionId, detail);
}

function getToken() {
  return new Promise((resolve) => {
    try {
      chrome.storage.sync.get(["extensionToken"], (r) => resolve(r.extensionToken ?? null));
    } catch {
      console.warn('[LeetGeek] Extension context invalidated — reload page');
      resolve(null);
    }
  });
}

function getCsrf() {
  const m = document.cookie.match(/csrftoken=([^;]+)/);
  return m ? m[1] : "";
}

async function fetchSubmissionDetail(submissionId) {
  const query = `
    query submissionDetails($submissionId: Int!) {
      submissionDetails(submissionId: $submissionId) {
        code
        lang { name }
        question {
          questionId title titleSlug difficulty
          topicTags { name }
        }
      }
    }
  `;
  try {
    const resp = await fetch("https://leetcode.com/graphql/", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-csrftoken": getCsrf(), Referer: "https://leetcode.com" },
      body: JSON.stringify({ query, variables: { submissionId: parseInt(submissionId, 10) } }),
    });
    const json = await resp.json();
    return json?.data?.submissionDetails ?? null;
  } catch (err) {
    console.error("[LeetGeek] GraphQL error:", err);
    return null;
  }
}

async function syncToBackend(token, submissionId, detail) {
  const payload = {
    submissionId,
    code: detail.code,
    language: detail.lang.name,
    platform: 'leetcode',
    problem: {
      questionId: detail.question.questionId,
      title: detail.question.title,
      titleSlug: detail.question.titleSlug,
      difficulty: detail.question.difficulty,
      topicTags: detail.question.topicTags,
    },
  };

  console.log('[LeetGeek] Syncing to backend via background worker...');

  // 1. Try background service worker first (bypasses Brave Shields & Edge Strict Tracking Prevention)
  try {
    const bgResponse = await new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(
        { type: "SYNC_SUBMISSION", token, payload },
        (res) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve(res);
          }
        }
      );
    });

    if (bgResponse?.ok) {
      const paths = bgResponse.data?.filePaths ?? [bgResponse.data?.filePath];
      console.log(`[LeetGeek] ✓ Committed: ${paths.filter(Boolean).join(", ")}`);
      return;
    } else if (bgResponse?.data?.status === "already_synced") {
      console.log("[LeetGeek] Already synced.");
      return;
    } else if (bgResponse?.error) {
      console.error("[LeetGeek] Background worker sync error:", bgResponse.error);
      return;
    }
  } catch (bgErr) {
    console.warn("[LeetGeek] Background worker unavailable, attempting direct fetch:", bgErr?.message);
  }

  // 2. Fallback to direct fetch
  try {
    const resp = await fetch(`${BACKEND}/api/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-extension-token": token },
      body: JSON.stringify(payload),
    });
    const result = await resp.json();
    if (result.status === "committed") {
      const paths = result.filePaths ?? [result.filePath];
      console.log(`[LeetGeek] ✓ Committed: ${paths.join(", ")}`);
      chrome.runtime.sendMessage({ type: "COMMITTED", filePath: paths[0] });
    } else if (result.status === "already_synced") {
      console.log("[LeetGeek] Already synced.");
    } else {
      console.error("[LeetGeek] Error:", result.error);
      chrome.runtime.sendMessage({ type: "ERROR", error: result.error });
    }
  } catch (err) {
    console.error("[LeetGeek] Network error on sync:", err);
  }
}
