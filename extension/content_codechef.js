const BACKEND = 'https://leet-geek.vercel.app';

console.log('[LeetGeek] CodeChef content script loaded');

// Mark this platform as "seen" so the dashboard can show it as connected.
try { chrome.storage.local.get(['lg_seen'], (r) => { const s = r.lg_seen || {}; if (!s.codechef) { s.codechef = true; chrome.storage.local.set({ lg_seen: s }); } }); } catch {}

// Inject page-context interceptor
(function injectScript() {
  const s = document.createElement('script');
  s.src = chrome.runtime.getURL('inject_codechef.js');
  s.onload = () => s.remove();
  (document.head || document.documentElement).appendChild(s);
})();

// Extract problem code from URL
// URLs: /problems/FLOW008  or  /COOK140/problems/FLOW008
function getProblemCode() {
  const m = location.pathname.match(/\/problems\/([\w]+)/);
  return m ? m[1] : null;
}

// Fetch problem metadata from CodeChef API
async function fetchCCProblemDetail(code) {
  try {
    // Try both endpoints — contest practice + direct problem API
    const urls = [
      `https://www.codechef.com/api/contests/PRACTICE/problems/${code}`,
      `https://www.codechef.com/api/problems/${code}`,
    ];
    for (const url of urls) {
      const res = await fetch(url, { credentials: 'include' });
      if (res.ok) return await res.json();
    }
  } catch {}
  return null;
}

// Scrape tags from CodeChef problem page DOM
function getTagsFromDom() {
  const tags = [];
  for (const sel of [
    '[class*="tag"] a',
    '[class*="Tag"] a',
    '[class*="problem-tag"]',
    '[class*="problemTag"]',
    '.tags-list a',
    '[data-test-id*="tag"]',
    '#problem-tags a',
    '[class*="badge"] a',
  ]) {
    try {
      document.querySelectorAll(sel).forEach((el) => {
        const t = el.textContent?.trim();
        if (t && t.length > 1 && t.length < 40) tags.push({ name: t });
      });
      if (tags.length) break;
    } catch {}
  }
  return tags;
}

// Detect language from CodeChef editor dropdown
function detectLanguage() {
  const candidates = [
    document.querySelector('[name="language"]'),
    document.querySelector('select[id*="lang"]'),
    document.querySelector('[class*="language"] select'),
    document.querySelector('[class*="LanguageSelector"] [class*="selected"]'),
    document.querySelector('[data-language]'),
    ...document.querySelectorAll('option:checked'),
  ];
  for (const el of candidates) {
    if (!el) continue;
    const val = (el.value ?? el.textContent ?? el.getAttribute('data-language') ?? '').toLowerCase();
    if (!val) continue;
    if (val.includes('python')) return 'python3';
    if (val.includes('java') && !val.includes('script')) return 'java';
    if (val.includes('c++') || val === 'cpp17' || val === 'cpp14' || val === 'cpp') return 'cpp';
    if (val.includes('javascript') || val === 'js') return 'javascript';
    if (val === 'c') return 'c';
  }
  return 'cpp';
}

// Get code from editor (DOM fallback)
function getEditorCode() {
  // Ace: read from element's attached instance (avoid output console)
  for (const el of document.querySelectorAll('.ace_editor:not([class*="output"]):not([id*="output"])')) {
    try {
      const val = el.env?.editor?.getValue?.();
      if (val && val.trim().length > 10 && !val.includes("Total Score =")) return val;
    } catch {}
  }
  // Ace: internal registry
  if (window.ace) {
    try {
      const instances = window.ace.edit.__instances ?? {};
      for (const ed of Object.values(instances)) {
        const val = ed?.getValue?.();
        if (val && val.trim().length > 10 && !val.includes("Total Score =")) return val;
      }
    } catch {}
    for (const id of ['code', 'editor', 'aceEditor', 'code-editor']) {
      try {
        const val = window.ace.edit(id).getValue();
        if (val && val.trim().length > 10 && !val.includes("Total Score =")) return val;
      } catch {}
    }
  }
  // Monaco
  if (window.monaco?.editor) {
    const models = window.monaco.editor.getModels();
    for (const m of models) {
      const val = m.getValue();
      if (val && val.trim().length > 10 && !val.includes("Total Score =") && !val.includes("Execution Time:")) return val;
    }
  }
  // CodeMirror
  const cm = document.querySelector('.CodeMirror');
  if (cm?.CodeMirror) return cm.CodeMirror.getValue();

  // Textarea fallback — explicitly skip output textareas
  for (const ta of document.querySelectorAll('textarea:not([readonly]):not([id*="output"]):not([class*="output"])')) {
    const val = ta.value;
    if (val && val.trim().length > 10 && !val.includes("Total Score =") && !val.includes("Execution Time:")) return val;
  }
  return null;
}

async function syncToBackend(token, submissionId, problemCode, detail, overrideCode, overrideLang) {
  const language = overrideLang ?? detectLanguage();
  const code = overrideCode ?? getEditorCode();
  if (!code) {
    console.warn('[LeetGeek] CodeChef: could not extract code from submission/editor');
    return;
  }

  const problemName = detail?.problem_name ?? problemCode;
  const difficulty = detail?.difficulty_rating
    ? (detail.difficulty_rating <= 1500 ? 'Easy' : detail.difficulty_rating <= 2500 ? 'Medium' : 'Hard')
    : 'Medium';
  // Tags: DOM first, then API, then Uncategorized
  const domTags = getTagsFromDom();
  const rawApiTags = detail?.tags ?? detail?.topic_list ?? detail?.categories ?? [];
  const apiTags = rawApiTags.map((t) => ({ name: typeof t === 'string' ? t : (t.name ?? t) }));
  const tags = domTags.length ? domTags : apiTags.length ? apiTags : [{ name: 'Uncategorized' }];

  const payload = {
    submissionId,
    code,
    language,
    platform: 'codechef',
    problem: {
      questionId: String(detail?.problem_id ?? problemCode),
      title: problemName,
      titleSlug: problemCode.toLowerCase(),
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
      console.log(`[LeetGeek] CodeChef ✓ Committed: ${paths.filter(Boolean).join(", ")}`);
      return;
    } else if (bgResponse?.data?.status === "already_synced") {
      console.log("[LeetGeek] CodeChef: already synced.");
      return;
    } else if (bgResponse?.error) {
      console.error("[LeetGeek] CodeChef background sync error:", bgResponse.error);
      return;
    }
  } catch (bgErr) {
    console.warn("[LeetGeek] Background worker unavailable, falling back to direct fetch:", bgErr?.message);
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
    console.log('[LeetGeek] CodeChef sync result:', data);
    if (data.status === 'committed') {
      const paths = data.filePaths ?? [data.filePath];
      console.log(`[LeetGeek] CodeChef ✓ Committed: ${paths.join(', ')}`);
      chrome.runtime.sendMessage({ type: 'COMMITTED', filePath: paths[0] });
    } else if (data.status === 'already_synced') {
      console.log('[LeetGeek] CodeChef: already synced.');
    } else {
      console.error('[LeetGeek] CodeChef error:', data.error);
      chrome.runtime.sendMessage({ type: 'ERROR', error: data.error });
    }
  } catch (err) {
    console.error('[LeetGeek] CodeChef sync error:', err);
    chrome.runtime.sendMessage({ type: 'ERROR', error: String(err) });
  }
}

// --- Primary: event from inject_codechef.js ---
let handled = false;
let domHandled = false;

window.addEventListener('__leetgeek_cc_accepted', async (e) => {
  if (handled || domHandled) return;
  handled = true;
  domHandled = true;
  setTimeout(() => { handled = false; domHandled = false; }, 15000);

  const { submissionId, code: interceptedCode, language: interceptedLang } = e.detail;
  console.log('[LeetGeek] CodeChef accepted event', submissionId);

  const problemCode = getProblemCode();
  if (!problemCode) {
    console.warn('[LeetGeek] CodeChef: could not determine problem code from URL');
    return;
  }

  let token = null;
  try {
    token = await new Promise((resolve) => {
      chrome.storage.sync.get(['extensionToken'], (r) => resolve(r.extensionToken ?? null));
    });
  } catch {
    console.warn('[LeetGeek] CodeChef: extension context invalidated — reload page');
    return;
  }
  if (!token) {
    console.warn('[LeetGeek] CodeChef: no extension token — visit the LeetGeek app to get one');
    return;
  }

  const detail = await fetchCCProblemDetail(problemCode);
  await syncToBackend(token, submissionId, problemCode, detail, interceptedCode, interceptedLang);
});

// --- Wrong submission: suggest a video solution ---
let _wrongToastAt = 0;

document.addEventListener('click', (e) => {
  const btn = e.target.closest('button, [class*="submit"], [id*="submit"]');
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
    sendResponse({
      title: getProblemCode(),
      platform: "codechef",
    });
  } else if (msg?.type === "SHOW_VIDEO_SUGGESTION") {
    showVideoSuggestion(msg.status || "Solution Help");
    sendResponse({ ok: true });
  }
});

let _lastCcFailedCode = null;
let _lastCcFailedLang = null;

window.addEventListener('__leetgeek_cc_wrong', (e) => {
  if (e.detail?.code) _lastCcFailedCode = e.detail.code;
  if (e.detail?.lang) _lastCcFailedLang = e.detail.lang;
  const now = Date.now();
  if (now - _wrongToastAt < 10000) return;
  _wrongToastAt = now;
  showVideoSuggestion(e.detail?.status, _lastCcFailedCode, _lastCcFailedLang);
});

async function fetchCcYouTube(problemCode) {
  try {
    const bgRes = await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "FETCH_YOUTUBE", title: problemCode, platform: "codechef" }, (res) => {
        if (chrome.runtime.lastError) resolve(null);
        else resolve(res);
      });
    });
    if (bgRes?.ok && bgRes.data?.videos?.[0]) return bgRes.data.videos[0];
  } catch {}

  try {
    const res = await fetch(`${BACKEND}/api/youtube?q=${encodeURIComponent(problemCode)}&platform=codechef`);
    if (res.ok) {
      const data = await res.json();
      return data.videos?.[0] || null;
    }
  } catch {}
  return null;
}

async function showVideoSuggestion(status, failedCode = null, failedLang = null) {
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

  const problemCode = getProblemCode();
  if (!problemCode) return;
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
  msg.textContent = `CodeChef ${status || "Not accepted"} — stuck on this problem?`;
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

      const code = failedCode || getEditorCode();
      const token = await getToken();

      try {
        const hintRes = await new Promise((resolve) => {
          chrome.runtime.sendMessage(
            {
              type: "GET_AI_HINT",
              token,
              problem: { title: problemCode },
              code,
              language: failedLang || detectLanguage(),
              verdict: status || "Failed",
              platform: "codechef",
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

    const video = await fetchCcYouTube(problemCode);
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

    const fallbackUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(problemCode + " codechef solution")}`;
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

// --- DOM fallback: watch for verdicts ---
let domTimer = null;

const CC_FAIL_VERDICTS = [
  "Wrong Answer", "Time Limit Exceeded", "Compilation Error", "Compile Error",
  "Runtime Error", "Wrong", "WA", "TLE", "CTE", "RE"
];

function checkDomForWrong() {
  for (const el of document.querySelectorAll('[class*="verdict"], [class*="status"], [class*="result"]')) {
    const t = el.textContent?.trim() || "";
    if (t.toLowerCase().includes("accepted") || t.toLowerCase().includes("correct")) continue;
    const matched = CC_FAIL_VERDICTS.find((v) => t === v || t.startsWith(v));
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

  const successEl = findSuccessElement();
  if (!successEl) return;

  domHandled = true;
  handled = true;
  setTimeout(() => { domHandled = false; handled = false; }, 15000);

  console.log('[LeetGeek] CodeChef DOM fallback: accepted detected');

  const problemCode = getProblemCode();
  if (!problemCode) return;

  let token = null;
  try {
    token = await new Promise((resolve) => {
      chrome.storage.sync.get(['extensionToken'], (r) => resolve(r.extensionToken ?? null));
    });
  } catch {
    console.warn('[LeetGeek] CodeChef: extension context invalidated — reload page');
    return;
  }
  if (!token) {
    console.warn('[LeetGeek] CodeChef DOM: no extension token');
    return;
  }

  const submissionId = String(Date.now()); // DOM fallback has no submission ID
  const detail = await fetchCCProblemDetail(problemCode);
  await syncToBackend(token, submissionId, problemCode, detail);
}

function findSuccessElement() {
  // "Well done, it's correct!" banner
  for (const el of document.querySelectorAll('div, p, span, h2, h3')) {
    const t = el.textContent?.trim() ?? '';
    if (t.includes("Well done") && t.includes("correct")) return el;
  }
  // "Total Score = 100%" row
  for (const el of document.querySelectorAll('td, div')) {
    const t = el.textContent?.trim() ?? '';
    if (/Total\s+Score\s*=\s*100%/i.test(t)) return el;
  }
  return null;
}
