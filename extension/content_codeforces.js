const BACKEND = 'https://leet-geek.vercel.app';

console.log('[LeetGeek] Codeforces content script loaded');

// Mark this platform as "seen" so the dashboard can show it as connected.
try { chrome.storage.local.get(['lg_seen'], (r) => { const s = r.lg_seen || {}; if (!s.codeforces) { s.codeforces = true; chrome.storage.local.set({ lg_seen: s }); } }); } catch {}

// Codeforces submits via a full-page form POST that navigates to the status
// page — so instead of intercepting the submit, we read everything back from
// Codeforces itself: the official API for verdicts/metadata, and the submission
// page for the source. This runs on the status / submissions pages.

const RECENT_SECONDS = 300; // only auto-sync submissions from the last 5 minutes
const _syncedThisSession = new Set();

function getHandle() {
  for (const a of document.querySelectorAll('a[href^="/profile/"]')) {
    const m = a.getAttribute('href').match(/\/profile\/([^/?#]+)/);
    if (m && m[1]) return m[1];
  }
  return null;
}

function mapLanguage(pl) {
  const v = String(pl ?? '').toLowerCase();
  if (v.includes('python') || v.includes('pypy')) return 'python3';
  if (v.includes('c++') || v.includes('g++') || v.includes('clang++')) return 'cpp';
  if (v.includes('java') && !v.includes('script')) return 'java';
  if (v.includes('kotlin')) return 'kotlin';
  if (v.includes('c#') || v.includes('mono') || v.includes('.net')) return 'csharp';
  if (v.includes('javascript') || v.includes('node')) return 'javascript';
  if (v.includes('rust')) return 'rust';
  if (v.includes('go')) return 'go';
  if (/\bgcc\b|\bc11\b|\bc\b|clang/.test(v)) return 'c';
  return 'cpp';
}

function ratingToDifficulty(r) {
  if (!r) return 'Medium';
  if (r <= 1200) return 'Easy';
  if (r <= 1900) return 'Medium';
  return 'Hard';
}

// Pull the source from the submission page (same-origin, uses your session).
async function fetchSource(contestId, submissionId) {
  const urls = [
    `https://codeforces.com/contest/${contestId}/submission/${submissionId}`,
    `https://codeforces.com/problemset/submission/${contestId}/${submissionId}`,
  ];
  for (const url of urls) {
    try {
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) continue;
      const html = await res.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const pre = doc.querySelector('#program-source-text');
      const code = pre?.textContent;
      if (code && code.trim().length > 5) return code;
    } catch {}
  }
  return null;
}

async function getToken() {
  try {
    return await new Promise((resolve) => chrome.storage.sync.get(['extensionToken'], (r) => resolve(r.extensionToken ?? null)));
  } catch {
    console.warn('[LeetGeek] Codeforces: extension context invalidated — reload page');
    return null;
  }
}

async function syncSubmission(token, sub) {
  const p = sub.problem;
  const questionId = `${p.contestId}${p.index}`;
  if (_syncedThisSession.has(sub.id)) return;

  const code = await fetchSource(p.contestId, sub.id);
  if (!code) {
    console.warn('[LeetGeek] Codeforces: could not fetch source for', sub.id);
    return;
  }

  const payload = {
    submissionId: String(sub.id),
    code,
    language: mapLanguage(sub.programmingLanguage),
    platform: 'codeforces',
    problem: {
      questionId,
      title: p.name || questionId,
      titleSlug: questionId, // e.g. "1547B" → Codeforces/1547B.cpp
      difficulty: ratingToDifficulty(p.rating),
      topicTags: (p.tags && p.tags.length ? p.tags : ['Uncategorized']).map((t) => ({ name: t })),
    },
  };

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
      _syncedThisSession.add(sub.id);
      const paths = bgResponse.data?.filePaths ?? [bgResponse.data?.filePath];
      console.log(`[LeetGeek] Codeforces ✓ Committed: ${paths.filter(Boolean).join(", ")}`);
      return;
    } else if (bgResponse?.data?.status === "already_synced") {
      _syncedThisSession.add(sub.id);
      console.log("[LeetGeek] Codeforces: already synced.");
      return;
    } else if (bgResponse?.error) {
      console.error("[LeetGeek] Codeforces background sync error:", bgResponse.error);
      return;
    }
  } catch (bgErr) {
    console.warn("[LeetGeek] Codeforces background worker unavailable, falling back to direct fetch:", bgErr?.message);
  }

  try {
    const res = await fetch(`${BACKEND}/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-extension-token': token },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    console.log('[LeetGeek] Codeforces sync result:', data);
    if (data.status === 'committed') {
      _syncedThisSession.add(sub.id);
      const paths = data.filePaths ?? [data.filePath];
      console.log(`[LeetGeek] Codeforces ✓ Committed: ${paths.join(', ')}`);
      try { chrome.runtime.sendMessage({ type: 'COMMITTED', filePath: paths[0] }); } catch {}
    } else if (data.status === 'already_synced') {
      _syncedThisSession.add(sub.id);
      console.log('[LeetGeek] Codeforces: already synced.');
    } else {
      console.error('[LeetGeek] Codeforces error:', data.error);
    }
  } catch (err) {
    console.error('[LeetGeek] Codeforces sync error:', err);
  }
}

// Poll the API: look at the newest submission; if it's a recent Accepted, sync it.
// Keeps polling while the newest is still "TESTING" (verdict null).
async function run() {
  const handle = getHandle();
  if (!handle) {
    console.warn('[LeetGeek] Codeforces: no handle found — are you logged in?');
    return;
  }
  const token = await getToken();
  if (!token) {
    console.warn('[LeetGeek] Codeforces: no extension token — visit the LeetGeek app to get one');
    return;
  }

  const nowSec = () => Math.floor(new Date().getTime() / 1000);

  for (let i = 0; i < 20; i++) {
    try {
      const res = await fetch(`https://codeforces.com/api/user.status?handle=${encodeURIComponent(handle)}&from=1&count=10`);
      const data = await res.json();
      if (data.status === 'OK' && data.result.length) {
        const newest = data.result[0];
        const age = nowSec() - (newest.creationTimeSeconds || 0);
        console.log('[LeetGeek] Codeforces: newest submission', newest.id, 'verdict', newest.verdict, `${age}s ago`);

        // Only care about recent submissions (the one you just made).
        if (age > RECENT_SECONDS) return;
        if (!newest.verdict || newest.verdict === 'TESTING') {
          await new Promise((r) => setTimeout(r, 3000));
          continue;
        }
        if (newest.verdict === 'OK') {
          await syncSubmission(token, newest);
        } else {
          console.log('[LeetGeek] Codeforces: latest submission not accepted —', newest.verdict);
          const verdictDisplay = newest.verdict.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
          showVideoSuggestion(verdictDisplay, p.name || questionId);
        }
        return;
      }
    } catch (e) {
      console.warn('[LeetGeek] Codeforces API error', e);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
}

// Allow popup to query current problem or trigger video suggestion
chrome.runtime?.onMessage?.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "GET_PROBLEM_INFO") {
    const titleEl = document.querySelector('.title, .problem-statement .header .title');
    const title = titleEl ? titleEl.textContent.trim().replace(/^[A-Z0-9]+\.\s*/, '') : '';
    sendResponse({
      title: title || (document.title || '').replace(/\s*-\s*Codeforces.*$/i, '').trim(),
      platform: "codeforces",
    });
  } else if (msg?.type === "SHOW_VIDEO_SUGGESTION") {
    showVideoSuggestion(msg.status || "Solution Help", msg.title);
    sendResponse({ ok: true });
  }
});

async function showVideoSuggestion(status, problemTitle) {
  const title = problemTitle || (document.title || "").replace(/\s*-\s*Codeforces.*$/i, "").trim();
  if (!title) return;
  document.getElementById("__leetgeek_toast")?.remove();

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
  close.onclick = () => box.remove();
  head.appendChild(brand);
  head.appendChild(close);

  const msg = document.createElement("div");
  msg.textContent = `Codeforces ${status || "Not accepted"} — stuck on this problem?`;
  msg.style.cssText = "font-weight:600;font-size:12px;color:#d1d5db;margin-bottom:10px;";

  box.appendChild(head);
  box.appendChild(msg);

  let dismissTimer = setTimeout(() => box.remove(), 25000);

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

      let token = await getToken();
      try {
        const hintRes = await new Promise((resolve) => {
          chrome.runtime.sendMessage(
            {
              type: "GET_AI_HINT",
              token,
              problem: { title },
              code: "",
              language: "cpp",
              verdict: status || "Failed",
              platform: "codeforces",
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
      } catch {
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

  if (prefs.enableVideoSolutions) {
    const contentArea = document.createElement("div");
    contentArea.textContent = "Loading solution video...";
    contentArea.style.cssText = "font-size:12px;color:#9ca3af;";
    box.appendChild(contentArea);

    (document.body || document.documentElement).appendChild(box);

    let video = null;
    try {
      const bgRes = await new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: "FETCH_YOUTUBE", title, platform: "codeforces" }, (res) => {
          if (chrome.runtime.lastError) resolve(null);
          else resolve(res);
        });
      });
      if (bgRes?.ok && bgRes.data?.videos?.[0]) video = bgRes.data.videos[0];
    } catch {}

    if (!video) {
      try {
        const res = await fetch(`${BACKEND}/api/youtube?q=${encodeURIComponent(title)}&platform=codeforces`);
        if (res.ok) {
          const data = await res.json();
          video = data.videos?.[0];
        }
      } catch {}
    }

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
        "background:#f97316;color:#ffffff;padding:8px 12px;border-radius:8px;";

      contentArea.appendChild(videoTitle);
      contentArea.appendChild(channel);
      contentArea.appendChild(link);
      return;
    }

    const fallbackUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(title + " codeforces solution")}`;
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

run();
