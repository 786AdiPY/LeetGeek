const BACKEND = 'https://leet-geek.vercel.app';

console.log('[LeetGeek] HackerRank content script loaded');

// Mark this platform as "seen" so the dashboard can show it as connected.
try { chrome.storage.local.get(['lg_seen'], (r) => { const s = r.lg_seen || {}; if (!s.hackerrank) { s.hackerrank = true; chrome.storage.local.set({ lg_seen: s }); } }); } catch {}

// Inject page-context interceptor
(function injectScript() {
  const s = document.createElement('script');
  s.src = chrome.runtime.getURL('inject_hackerrank.js');
  s.onload = () => s.remove();
  (document.head || document.documentElement).appendChild(s);
})();

// Challenge slug from the URL:
//   /challenges/{slug}/problem
//   /contests/{contest}/challenges/{slug}
function getSlug() {
  const m = location.pathname.match(/\/challenges\/([^/]+)/i);
  return m ? m[1] : null;
}

function getTitle(slug) {
  const sels = [
    '.challenge-page-label',
    '.hr_tour-challenge_name',
    '.challenge-name-details h1',
    '.ui-icon-challenge-name',
    'h1.page-label',
    'header h1',
  ];
  for (const s of sels) {
    const el = document.querySelector(s);
    const t = el?.textContent?.trim();
    if (t && t.length > 1 && t.length < 120) return t;
  }
  // Fallback: derive from slug
  return slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function getDifficulty() {
  for (const el of document.querySelectorAll('[class*="difficulty"], .difficulty-block, .ui-icon-difficulty')) {
    const t = el.textContent?.trim().toLowerCase() ?? '';
    if (t.includes('easy')) return 'Easy';
    if (t.includes('medium')) return 'Medium';
    if (t.includes('hard')) return 'Hard';
  }
  return 'Medium';
}

function getTags() {
  const tags = [];
  for (const el of document.querySelectorAll('.challenge-domain a, [class*="topic"] a, .breadcrumb a')) {
    const t = el.textContent?.trim();
    if (t && t.length > 1 && t.length < 40 && !/^home$/i.test(t)) tags.push({ name: t });
  }
  return tags;
}

// HackerRank language ids → our canonical language.
function mapLanguage(lang) {
  const v = String(lang ?? '').toLowerCase();
  if (v.includes('python') || v.includes('pypy')) return 'python3';
  if (v.includes('cpp') || v.includes('c++')) return 'cpp';
  if (v.includes('java') && !v.includes('script')) return 'java';
  if (v.includes('kotlin')) return 'kotlin';
  if (v.includes('csharp') || v.includes('c#')) return 'csharp';
  if (v.includes('javascript') || v.includes('node')) return 'javascript';
  if (v.includes('rust')) return 'rust';
  if (v === 'go' || v.includes('golang')) return 'go';
  if (v === 'c' || v.includes('clang')) return 'c';
  return 'cpp';
}

async function syncToBackend(token, detail) {
  const slug = getSlug();
  if (!slug) { console.warn('[LeetGeek] HackerRank: no slug in URL'); return; }
  if (!detail.code) { console.warn('[LeetGeek] HackerRank: no code captured'); return; }

  const payload = {
    submissionId: detail.submissionId,
    code: detail.code,
    language: mapLanguage(detail.lang),
    platform: 'hackerrank',
    problem: {
      questionId: slug,
      title: getTitle(slug),
      titleSlug: slug,
      difficulty: getDifficulty(),
      topicTags: getTags().length ? getTags() : [{ name: 'Uncategorized' }],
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
      const paths = bgResponse.data?.filePaths ?? [bgResponse.data?.filePath];
      console.log(`[LeetGeek] HackerRank ✓ Committed: ${paths.filter(Boolean).join(", ")}`);
      return;
    } else if (bgResponse?.data?.status === "already_synced") {
      console.log("[LeetGeek] HackerRank: already synced.");
      return;
    } else if (bgResponse?.error) {
      console.error("[LeetGeek] HackerRank background sync error:", bgResponse.error);
      return;
    }
  } catch (bgErr) {
    console.warn("[LeetGeek] HackerRank background worker unavailable, falling back to direct fetch:", bgErr?.message);
  }

  try {
    const res = await fetch(`${BACKEND}/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-extension-token': token },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    console.log('[LeetGeek] HackerRank sync result:', data);
    if (data.status === 'committed') {
      const paths = data.filePaths ?? [data.filePath];
      console.log(`[LeetGeek] HackerRank ✓ Committed: ${paths.join(', ')}`);
      try { chrome.runtime.sendMessage({ type: 'COMMITTED', filePath: paths[0] }); } catch {}
    } else if (data.status === 'already_synced') {
      console.log('[LeetGeek] HackerRank: already synced.');
    } else {
      console.error('[LeetGeek] HackerRank error:', data.error);
    }
  } catch (err) {
    console.error('[LeetGeek] HackerRank sync error:', err);
  }
}

let handled = false;
let _wrongToastAt = 0;

document.addEventListener('click', (e) => {
  const btn = e.target.closest('button, [class*="submit"], [id*="submit"], [class*="run-code"]');
  if (btn) {
    const text = (btn.textContent || '').toLowerCase();
    if (text.includes('submit') || text.includes('run')) {
      _wrongToastAt = 0;
    }
  }
}, true);

// Allow popup to query current problem or trigger video suggestion
chrome.runtime?.onMessage?.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "GET_PROBLEM_INFO") {
    const slug = getSlug();
    sendResponse({
      title: slug ? getTitle(slug) : '',
      platform: "hackerrank",
    });
  } else if (msg?.type === "SHOW_VIDEO_SUGGESTION") {
    showVideoSuggestion(msg.status || "Solution Help");
    sendResponse({ ok: true });
  }
});

window.addEventListener('__leetgeek_hr_wrong', (e) => {
  const now = Date.now();
  if (now - _wrongToastAt < 10000) return;
  _wrongToastAt = now;
  showVideoSuggestion(e.detail?.status);
});

async function showVideoSuggestion(status, platformName = "hackerrank") {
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

  const slug = getSlug();
  const title = slug ? getTitle(slug) : "";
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
  msg.textContent = `HackerRank ${status || "Not accepted"} — stuck on this problem?`;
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

      let token = null;
      try {
        token = await new Promise((r) => chrome.storage.sync.get(['extensionToken'], (res) => r(res.extensionToken ?? null)));
      } catch {}

      try {
        const hintRes = await new Promise((resolve) => {
          chrome.runtime.sendMessage(
            {
              type: "GET_AI_HINT",
              token,
              problem: { title },
              code: "",
              language: "unknown",
              verdict: status || "Failed",
              platform: "hackerrank",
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
        chrome.runtime.sendMessage({ type: "FETCH_YOUTUBE", title, platform: platformName }, (res) => {
          if (chrome.runtime.lastError) resolve(null);
          else resolve(res);
        });
      });
      if (bgRes?.ok && bgRes.data?.videos?.[0]) video = bgRes.data.videos[0];
    } catch {}

    if (!video) {
      try {
        const res = await fetch(`${BACKEND}/api/youtube?q=${encodeURIComponent(title)}&platform=${platformName}`);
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

    const fallbackUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(title + " hackerrank solution")}`;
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

window.addEventListener('__leetgeek_hr_accepted', async (e) => {
  if (handled) return;
  handled = true;
  document.getElementById("__leetgeek_toast")?.remove();
  setTimeout(() => { handled = false; }, 15000);

  let token = null;
  try {
    token = await new Promise((resolve) => chrome.storage.sync.get(['extensionToken'], (r) => resolve(r.extensionToken ?? null)));
  } catch {
    console.warn('[LeetGeek] HackerRank: extension context invalidated — reload page');
    return;
  }
  if (!token) {
    console.warn('[LeetGeek] HackerRank: no extension token — visit the LeetGeek app to get one');
    return;
  }
  await syncToBackend(token, e.detail);
});
