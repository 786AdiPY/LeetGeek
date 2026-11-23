// LeetGeek — background service worker
const BACKEND = "https://leet-geek.vercel.app";

// Helper for fetch with abort timeout
async function fetchWithTimeout(url, options = {}, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

// Badge notification helpers
function setBadge(text, color, durationMs = 4000) {
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
  if (durationMs > 0) {
    setTimeout(() => {
      chrome.action.setBadgeText({ text: "" });
    }, durationMs);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "COMMITTED") {
    setBadge("✓", "#22c55e", 4000);
    return false;
  }

  if (msg.type === "ERROR") {
    setBadge("!", "#ef4444", 4000);
    return false;
  }

  // 1. Proxied sync for Edge / Brave compatibility
  // (Extension service worker requests are exempt from Brave Shields & Edge Strict Tracking Prevention)
  if (msg.type === "SYNC_SUBMISSION") {
    (async () => {
      const { token, payload } = msg;
      let lastErr = null;

      // Retry up to 2 times on network glitch/cold start
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const res = await fetchWithTimeout(
            `${BACKEND}/api/sync`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-extension-token": token || "",
              },
              body: JSON.stringify(payload),
            },
            30000
          );

          const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
          if (res.ok && (data.status === "committed" || data.status === "already_synced")) {
            setBadge("✓", "#22c55e", 4000);
            sendResponse({ ok: true, data });
            return;
          } else {
            setBadge("!", "#ef4444", 4000);
            sendResponse({ ok: false, error: data.error || `HTTP ${res.status}`, data });
            return;
          }
        } catch (err) {
          lastErr = err;
          if (attempt < 2) {
            await new Promise((resolve) => setTimeout(resolve, 1500));
          }
        }
      }

      setBadge("!", "#ef4444", 4000);
      sendResponse({
        ok: false,
        error: lastErr?.message || "Network timeout connecting to LeetGeek backend",
      });
    })();
    return true; // async sendResponse
  }

  // 2. Proxied YouTube recommendation search
  if (msg.type === "FETCH_YOUTUBE") {
    (async () => {
      const { title, platform = "leetcode" } = msg;
      try {
        const url = `${BACKEND}/api/youtube?q=${encodeURIComponent(title)}&platform=${encodeURIComponent(platform)}`;
        const res = await fetchWithTimeout(url, {}, 10000);
        if (!res.ok) {
          sendResponse({ ok: false, error: `HTTP ${res.status}` });
          return;
        }
        const data = await res.json();
        sendResponse({ ok: true, data });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
    })();
    return true; // async sendResponse
  }

  // 3. Proxied AI Hint generation
  if (msg.type === "GET_AI_HINT") {
    (async () => {
      const { token, problem, code, language, verdict, platform = "leetcode", aiConfig } = msg;
      try {
        const headers = { "Content-Type": "application/json" };
        if (token) headers["x-extension-token"] = token;

        const res = await fetchWithTimeout(
          `${BACKEND}/api/hint`,
          {
            method: "POST",
            headers,
            body: JSON.stringify({ problem, code, language, verdict, platform, aiConfig }),
          },
          35000
        );

        const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        if (res.ok && data.hint) {
          sendResponse({ ok: true, hint: data.hint });
        } else {
          sendResponse({
            ok: false,
            error: data.error || "Failed to generate AI hint",
            needsKey: data.needsKey || false,
          });
        }
      } catch (err) {
        sendResponse({ ok: false, error: err.message || "Network timeout getting AI hint" });
      }
    })();
    return true; // async sendResponse
  }

  // 4. Update / test AI config from popup
  if (msg.type === "UPDATE_AI_CONFIG") {
    (async () => {
      const { token, aiConfig } = msg;
      try {
        const res = await fetchWithTimeout(
          `${BACKEND}/api/user`,
          {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              "x-extension-token": token,
            },
            body: JSON.stringify({ aiConfig }),
          },
          15000
        );

        const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        if (res.ok) {
          sendResponse({ ok: true, data });
        } else {
          sendResponse({ ok: false, error: data.error || `HTTP ${res.status}` });
        }
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
    })();
    return true; // async sendResponse
  }

  return false;
});
