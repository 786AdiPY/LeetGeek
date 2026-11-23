const BACKEND = 'https://leet-geek.vercel.app';

console.log('[LeetGeek] GFG content script loaded');

// Mark this platform as "seen" so the dashboard can show it as connected.
try { chrome.storage.local.get(['lg_seen'], (r) => { const s = r.lg_seen || {}; if (!s.geeksforgeeks) { s.geeksforgeeks = true; chrome.storage.local.set({ lg_seen: s }); } }); } catch {}

// Inject page-context interceptor
(function injectScript() {
  const s = document.createElement('script');
  s.src = chrome.runtime.getURL('inject_gfg.js');
  s.onload = () => s.remove();
  (document.head || document.documentElement).appendChild(s);
})();

// Cache tags + slug at page load — before SPA navigates away on submit
let _cachedSlug = null;
let _cachedTags = [];

function cachePageData() {
  _cachedSlug = location.pathname.match(/\/problems?\/([\w-]+)/)?.[1] ?? null;
  const tags = getTagsFromDom();
  if (tags.length) {
    _cachedTags = tags;
    console.log('[LeetGeek] GFG: cached tags:', tags.map(t => t.name).join(', '));
  }
}

// Re-cache when DOM updates (SPA may lazy-load tags)
let _cacheTimer = null;
new MutationObserver(() => {
  if (_cacheTimer) clearTimeout(_cacheTimer);
  _cacheTimer = setTimeout(() => {
    const tags = getTagsFromDom();
    if (tags.length) { _cachedTags = tags; }
  }, 500);
}).observe(document.body, { childList: true, subtree: true });

// Retry until tags found (GFG may lazy-load topic tags section)
let _cacheRetries = 0;
function scheduleCacheRetry() {
  if (_cachedTags.length || _cacheRetries >= 10) return;
  _cacheRetries++;
  setTimeout(() => { cachePageData(); scheduleCacheRetry(); }, _cacheRetries * 1000);
}
setTimeout(() => { cachePageData(); scheduleCacheRetry(); }, 1000);

// Extract problem slug from URL
// URLs: /problems/second-largest3735/1  or  /problems/reverse-a-string/1
function getProblemSlug() {
  // Use cached slug (captured before SPA navigation)
  if (_cachedSlug) return _cachedSlug;
  const m = location.pathname.match(/\/problems?\/([\w-]+)/);
  return m ? m[1] : null;
}

// Clean slug for filename: strip trailing digits GFG appends (e.g. "second-largest3735" → "second-largest")
function cleanSlug(slug) {
  return slug.replace(/-?\d+$/, '');
}

// Scrape topic tags directly from page DOM
function getTagsFromDom() {
  const tags = [];
  const seen = new Set();

  function addTag(t) {
    t = t?.trim();
    if (t && t.length > 1 && t.length < 50 && !seen.has(t)) {
      seen.add(t);
      tags.push({ name: t });
    }
  }

  // Strategy 1: find "Topic Tags" heading, walk up to 4 levels to find chip container
  for (const el of document.querySelectorAll('h2, h3, h4, button, div, span, p, b, strong')) {
    const text = el.textContent?.trim() ?? '';
    // Use startsWith-style match — textContent may have chevron char appended
    if (/topic\s*tags?/i.test(text) && text.length < 80) {
      let node = el;
      for (let i = 0; i < 4 && node; i++) {
        node.querySelectorAll('a, [class*="tag"] span, [class*="chip"]').forEach((chip) => {
          const t = chip.textContent?.trim() ?? '';
          if (t && !/topic\s*tags?/i.test(t) && t.length < 40) addTag(t);
        });
        if (tags.length) break;
        node = node.parentElement;
      }
      if (tags.length) break;
    }
  }
  if (tags.length) return tags;

  // Strategy 2: known GFG class selectors
  for (const sel of [
    '[class*="problems_tag"] a',
    '.problems_tag_container__kWANg a',
    '[class*="tag_container"] a',
    '[class*="tagContainer"] a',
    '[class*="topic"][class*="tag"] a',
    '[class*="TopicTag"] a',
    '[class*="problemTag"] a',
    '[class*="badge"] a',
    '[class*="chip"] span',
    '[class*="chip"]',
  ]) {
    try {
      document.querySelectorAll(sel).forEach((el) => addTag(el.textContent?.trim()));
      if (tags.length) break;
    } catch {}
  }
  return tags;
}

// Fetch problem metadata from GFG practice API
async function fetchGFGProblemDetail(slug) {
  try {
    const res = await fetch(`https://practiceapi.geeksforgeeks.org/api/latest/problems/${slug}/`, {
      credentials: 'include',
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// Detect language from GFG editor dropdown
function detectLanguage() {
  // GFG shows language in a select or button label
  const candidates = [
    document.querySelector('[class*="language"] button'),
    document.querySelector('[class*="Language"] button'),
    document.querySelector('[class*="lang-selector"]'),
    document.querySelector('[data-mode]'),
    document.querySelector('select[name*="lang"]'),
  ];
  for (const el of candidates) {
    if (!el) continue;
    const val = (el.textContent ?? el.value ?? el.getAttribute('data-mode') ?? '').toLowerCase();
    if (!val) continue;
    if (val.includes('python')) return 'python3';
    if (val.includes('java') && !val.includes('script')) return 'java';
    if (val.includes('c++') || val.includes('cpp')) return 'cpp';
    if (val.includes('javascript')) return 'javascript';
    if (/\bc\b/.test(val)) return 'c';
  }
  return 'cpp'; // GFG default
}

// Get code from editor
function getEditorCode() {
  // Ace: read editor instance attached to DOM element (avoids virtual-scroll DOM trap)
  for (const el of document.querySelectorAll('.ace_editor')) {
    try {
      // Ace stores editor on element after init: el.env.editor
      const val = el.env?.editor?.getValue?.();
      if (val && val.trim().length > 10) return val;
    } catch {}
  }
  // Ace: internal registry
  if (window.ace) {
    try {
      const instances = window.ace.edit.__instances ?? {};
      for (const ed of Object.values(instances)) {
        const val = ed?.getValue?.();
        if (val && val.trim().length > 10) return val;
      }
    } catch {}
    // Ace: try common container IDs used by GFG
    for (const id of ['code', 'editor', 'aceEditor', 'code-editor', 'ide-code-editor', 'ide_editor']) {
      try {
        const val = window.ace.edit(id).getValue();
        if (val && val.trim().length > 10) return val;
      } catch {}
    }
  }
  // CodeMirror
  const cm = document.querySelector('.CodeMirror');
  if (cm?.CodeMirror) return cm.CodeMirror.getValue();
  // Monaco
  if (window.monaco?.editor) {
    const models = window.monaco.editor.getModels();
    if (models.length) return models[0].getValue();
  }
  // Textarea fallback (GFG sometimes syncs code to hidden textarea)
  for (const ta of document.querySelectorAll('textarea')) {
    const val = ta.value;
    if (val && val.trim().length > 10) return val;
  }
  return null;
}

const GFG_LANG_MAP = {
  cpp: 'cpp', 'c++': 'cpp', cpp14: 'cpp', cpp17: 'cpp',
  java: 'java', python: 'python3', python3: 'python3',
  c: 'c', javascript: 'javascript', js: 'javascript',
};

async function syncToBackend(token, submissionId, slug, detail, codeFromEvent, langFromEvent) {
  const rawLang = langFromEvent ?? null;
  const language = (rawLang && GFG_LANG_MAP[rawLang.toLowerCase()]) ?? detectLanguage();
  const code = codeFromEvent || getEditorCode();
  if (!code) {
    console.warn('[LeetGeek] GFG: could not extract code from editor');
    return;
  }

  const info = detail?.data ?? detail ?? {};

  // Extract numeric ID from URL slug (e.g. "binary-search-1587115620" → "1587115620")
  const slugIdMatch = slug.match(/-?(\d{6,})$/);
  const problemId = String(info?.problem_id ?? info?.id ?? slugIdMatch?.[1] ?? submissionId);

  // Clean title: use API name, else derive from clean slug (no trailing number)
  const cleanTitle = info?.problem_name
    ?? cleanSlug(slug).replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).trim();

  const difficulty = info?.difficulty ?? info?.difficulty_level ?? info?.difficulty_rating ?? 'Medium';

  // Topic: cached page tags first (captured before SPA nav), then DOM, then API
  const domTags = _cachedTags.length ? _cachedTags : getTagsFromDom();
  const rawApiTags = info?.topic_list ?? info?.tags ?? info?.topic_tags ?? info?.subject_list ?? [];
  const apiTags = rawApiTags.map((t) => ({ name: typeof t === 'string' ? t : (t.name ?? t) }));
  const category = info?.category ?? info?.subject ?? null;
  const tags = domTags.length
    ? domTags
    : apiTags.length
    ? apiTags
    : category
    ? [{ name: category }]
    : [{ name: 'Uncategorized' }];

  const payload = {
    submissionId,
    code,
    language,
    platform: 'geeksforgeeks',
    problem: {
      questionId: problemId,
      title: cleanTitle,
      titleSlug: cleanSlug(slug),
      difficulty,
      topicTags: tags,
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
      console.log(`[LeetGeek] GFG ✓ Committed: ${paths.filter(Boolean).join(", ")}`);
      return;
    } else if (bgResponse?.data?.status === "already_synced") {
      console.log("[LeetGeek] GFG: already synced.");
      return;
    } else if (bgResponse?.error) {
      console.error("[LeetGeek] GFG background sync error:", bgResponse.error);
      return;
    }
  } catch (bgErr) {
    console.warn("[LeetGeek] GFG background worker unavailable, falling back to direct fetch:", bgErr?.message);
  }

  try {
    const res = await fetch(`${BACKEND}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-extension-token': token,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    console.log('[LeetGeek] GFG sync result:', data);
    if (data.status === 'committed') {
      const paths = data.filePaths ?? [data.filePath];
      console.log(`[LeetGeek] GFG ✓ Committed: ${paths.join(', ')}`);
      try { chrome.runtime.sendMessage({ type: 'COMMITTED', filePath: paths[0] }); } catch {}
    } else if (data.status === 'already_synced') {
      console.log('[LeetGeek] GFG: already synced.');
    } else {
      console.error('[LeetGeek] GFG error:', data.error);
      try { chrome.runtime.sendMessage({ type: 'ERROR', error: data.error }); } catch {}
    }
  } catch (err) {
    console.error('[LeetGeek] GFG sync error:', err);
    try { chrome.runtime.sendMessage({ type: 'ERROR', error: String(err) }); } catch {}
  }
}

async function handleAccepted(submissionId, codeFromEvent, langFromEvent) {
  const slug = getProblemSlug();
  if (!slug) { console.warn('[LeetGeek] GFG: no problem slug in URL'); return; }

  if (typeof chrome === 'undefined' || !chrome?.storage?.sync) {
    console.warn('[LeetGeek] GFG: extension context lost — reload the page');
    return;
  }
  let token = null;
  try {
    token = await new Promise((resolve) => {
      chrome.storage.sync.get(['extensionToken'], (r) => resolve(r.extensionToken ?? null));
    });
  } catch {
    console.warn('[LeetGeek] GFG: extension context invalidated — reload the page');
    return;
  }
  if (!token) { console.warn('[LeetGeek] GFG: no token — visit LeetGeek app'); return; }

  const detail = await fetchGFGProblemDetail(slug);
  await syncToBackend(token, submissionId, slug, detail, codeFromEvent, langFromEvent);
}

// --- Video Solution Suggestions ---
let _wrongToastAt = 0;

document.addEventListener('click', (e) => {
  const btn = e.target.closest('button, [class*="submit"], [id*="submit"], [class*="compile"]');
  if (btn) {
    const text = (btn.textContent || '').toLowerCase();
    if (text.includes('submit') || text.includes('compile') || text.includes('run')) {
      _wrongToastAt = 0;
    }
  }
}, true);

// Allow popup to query current problem or trigger video suggestion
chrome.runtime?.onMessage?.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "GET_PROBLEM_INFO") {
    const slug = getProblemSlug();
    const cleanTitle = slug ? cleanSlug(slug).replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).trim() : '';
    sendResponse({
      title: cleanTitle,
      platform: "geeksforgeeks",
    });
  } else if (msg?.type === "SHOW_VIDEO_SUGGESTION") {
    showVideoSuggestion(msg.status || "Solution Help");
    sendResponse({ ok: true });
  }
});

let _lastGfgFailedCode = null;
let _lastGfgFailedLang = null;

window.addEventListener('__leetgeek_gfg_wrong', (e) => {
  if (e.detail?.code) _lastGfgFailedCode = e.detail.code;
  if (e.detail?.lang) _lastGfgFailedLang = e.detail.lang;
  const now = Date.now();
  if (now - _wrongToastAt < 10000) return;
  _wrongToastAt = now;
  showVideoSuggestion(e.detail?.status, "geeksforgeeks", _lastGfgFailedCode, _lastGfgFailedLang);
});

async function fetchGfgYouTube(cleanTitle, platformName) {
  try {
    const bgRes = await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "FETCH_YOUTUBE", title: cleanTitle, platform: platformName }, (res) => {
        if (chrome.runtime.lastError) resolve(null);
        else resolve(res);
      });
    });
    if (bgRes?.ok && bgRes.data?.videos?.[0]) return bgRes.data.videos[0];
  } catch {}

  try {
    const res = await fetch(`${BACKEND}/api/youtube?q=${encodeURIComponent(cleanTitle)}&platform=${platformName}`);
    if (res.ok) {
      const data = await res.json();
      return data.videos?.[0] || null;
    }
  } catch {}
  return null;
}

function getGfgEditorCode() {
  if (_lastGfgFailedCode) return _lastGfgFailedCode;
  try {
    const lines = document.querySelectorAll('.monaco-editor .view-line');
    if (lines && lines.length > 0) return Array.from(lines).map(l => l.textContent).join('\n');
  } catch {}
  try {
    const ta = document.querySelector('textarea.ace_text-input, textarea');
    if (ta?.value) return ta.value;
  } catch {}
  return "";
}

async function showVideoSuggestion(status, platformName = "geeksforgeeks", failedCode = null, failedLang = null) {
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

  const slug = getProblemSlug();
  const cleanTitle = slug ? cleanSlug(slug).replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).trim() : '';
  if (!cleanTitle) return;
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
  msg.textContent = `GFG ${status || "Not accepted"} — stuck on this problem?`;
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

      const code = failedCode || getGfgEditorCode();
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
              problem: { title: cleanTitle },
              code,
              language: failedLang || "unknown",
              verdict: status || "Failed",
              platform: "geeksforgeeks",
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

    const video = await fetchGfgYouTube(cleanTitle, platformName);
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

    const fallbackUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanTitle + " " + platformName + " solution")}`;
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
}

// --- Primary: event from inject_gfg.js ---
let handled = false;
window.addEventListener('__leetgeek_gfg_accepted', async (e) => {
  if (handled) return;
  handled = true;
  document.getElementById("__leetgeek_toast")?.remove();
  setTimeout(() => { handled = false; }, 15000);
  console.log('[LeetGeek] GFG accepted event', e.detail.submissionId, 'code:', e.detail.code?.length ?? 0, 'chars');
  await handleAccepted(e.detail.submissionId, e.detail.code, e.detail.lang);
});

// --- DOM fallback: watch for "Accuracy : 100%" or failed verdicts ---
let domHandled = false;
let domTimer = null;

const GFG_FAIL_VERDICTS = [
  "Compilation Error", "Compile Error", "Wrong Answer", "Time Limit Exceeded",
  "Runtime Error", "Memory Limit Exceeded"
];

function checkDomForWrong() {
  for (const el of document.querySelectorAll('[class*="verdict"], [class*="status"], [class*="output"], [class*="result"], [class*="error"]')) {
    const t = el.textContent?.trim() || "";
    if (/accuracy\s*:?\s*100%/i.test(t)) continue;
    const matched = GFG_FAIL_VERDICTS.find((v) => t.includes(v));
    if (matched) {
      const now = Date.now();
      if (now - _wrongToastAt < 10000) return;
      _wrongToastAt = now;
      showVideoSuggestion(matched);
      return;
    }
  }
}

const observer = new MutationObserver(() => {
  if (domTimer) clearTimeout(domTimer);
  domTimer = setTimeout(() => {
    checkDomForAccepted();
    checkDomForWrong();
  }, 1000);
});
observer.observe(document.body, { childList: true, subtree: true, characterData: true });

async function checkDomForAccepted() {
  if (domHandled || handled) return;

  // Block on submissions list page (SPA navigates to ?sortBy=submissions)
  if (location.search.includes('sortBy=') || location.search.includes('page=')) return;

  // Only trigger if editor is present
  if (!document.querySelector('.ace_editor, .CodeMirror, [class*="monaco"]')) return;

  if (!findSuccessElement()) return;

  domHandled = true;
  setTimeout(() => { domHandled = false; }, 15000);

  console.log('[LeetGeek] GFG DOM fallback: accepted detected');
  await handleAccepted(String(Date.now()));
}

function findSuccessElement() {
  for (const el of document.querySelectorAll('div, p, span, td')) {
    const t = el.textContent?.trim() ?? '';
    // "Accuracy : 100%" or "Accuracy: 100%"
    if (/Accuracy\s*:?\s*100%/i.test(t)) return el;
    // "Points Scored X / X" where both numbers match
    const pts = t.match(/Points\s+Scored[^0-9]*(\d+)\s*\/\s*(\d+)/i);
    if (pts && pts[1] === pts[2] && pts[1] !== '0') return el;
  }
  return null;
}
