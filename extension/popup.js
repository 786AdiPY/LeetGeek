const tokenInput = document.getElementById("token");
const saveBtn = document.getElementById("save");
const statusEl = document.getElementById("status");

const aiProviderSelect = document.getElementById("ai-provider");
const aiKeyInput = document.getElementById("ai-key");
const saveAiBtn = document.getElementById("save-ai");
const aiStatusEl = document.getElementById("ai-status");

const toggleHints = document.getElementById("toggle-hints");
const toggleVideo = document.getElementById("toggle-video");

let activeProblem = null;

// Load stored settings
chrome.storage.sync.get(
  ["extensionToken", "aiProvider", "aiApiKey", "enableAiHints", "enableVideoSolutions"],
  (r) => {
    if (r.extensionToken) {
      tokenInput.value = r.extensionToken;
      showStatus("Connected ✓", "ok");
    }
    if (r.aiProvider && aiProviderSelect) {
      aiProviderSelect.value = r.aiProvider;
    }
    if (r.aiApiKey && aiKeyInput) {
      aiKeyInput.value = r.aiApiKey;
    }
    if (toggleHints) {
      toggleHints.checked = r.enableAiHints !== false; // default true
    }
    if (toggleVideo) {
      toggleVideo.checked = r.enableVideoSolutions !== false; // default true
    }
    updateProblemSectionVisibility();
  }
);

// Toggle listeners
if (toggleHints) {
  toggleHints.addEventListener("change", () => {
    chrome.storage.sync.set({ enableAiHints: toggleHints.checked });
    updateProblemSectionVisibility();
  });
}

if (toggleVideo) {
  toggleVideo.addEventListener("change", () => {
    chrome.storage.sync.set({ enableVideoSolutions: toggleVideo.checked });
    updateProblemSectionVisibility();
  });
}

function updateProblemSectionVisibility() {
  const section = document.getElementById("video-section");
  const hintBtn = document.getElementById("hint-btn");
  const videoBtn = document.getElementById("video-btn");

  const hintsEnabled = !toggleHints || toggleHints.checked;
  const videoEnabled = !toggleVideo || toggleVideo.checked;

  if (hintBtn) hintBtn.style.display = hintsEnabled ? "flex" : "none";
  if (videoBtn) videoBtn.style.display = videoEnabled ? "flex" : "none";

  if (section && activeProblem) {
    section.style.display = (hintsEnabled || videoEnabled) ? "block" : "none";
  }
}

saveBtn.addEventListener("click", () => {
  const token = tokenInput.value.trim();
  if (!token) {
    showStatus("Paste your token first.", "err");
    return;
  }
  chrome.storage.sync.set({ extensionToken: token }, () => {
    showStatus("Saved! Solve a problem to test.", "ok");
  });
});

if (saveAiBtn) {
  saveAiBtn.addEventListener("click", () => {
    const provider = aiProviderSelect.value;
    const apiKey = aiKeyInput.value.trim();
    const token = tokenInput.value.trim();

    chrome.storage.sync.set({ aiProvider: provider, aiApiKey: apiKey }, () => {
      if (token) {
        chrome.runtime.sendMessage(
          {
            type: "UPDATE_AI_CONFIG",
            token,
            aiConfig: { provider, apiKey },
          },
          (res) => {
            if (aiStatusEl) {
              aiStatusEl.style.display = "block";
              aiStatusEl.style.color = res?.ok ? "#22c55e" : "#eab308";
              aiStatusEl.textContent = res?.ok ? "AI Key synced with account ✓" : "Saved locally ✓";
              setTimeout(() => { aiStatusEl.style.display = "none"; }, 3000);
            }
          }
        );
      } else {
        if (aiStatusEl) {
          aiStatusEl.style.display = "block";
          aiStatusEl.style.color = "#22c55e";
          aiStatusEl.textContent = "AI Key saved locally ✓";
          setTimeout(() => { aiStatusEl.style.display = "none"; }, 3000);
        }
      }
    });
  });
}

function showStatus(msg, type) {
  statusEl.textContent = msg;
  statusEl.className = `status ${type}`;
}

// Check if current tab is on a supported coding platform
try {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs?.[0];
    if (!tab?.id) return;

    chrome.tabs.sendMessage(tab.id, { type: "GET_PROBLEM_INFO" }, (res) => {
      if (chrome.runtime.lastError || !res?.title) return;
      activeProblem = res;

      const titleEl = document.getElementById("problem-title");
      const platformEl = document.getElementById("problem-platform");
      const videoBtn = document.getElementById("video-btn");
      const hintBtn = document.getElementById("hint-btn");
      const hintBox = document.getElementById("hint-box");

      if (titleEl) titleEl.textContent = res.title;
      if (platformEl) platformEl.textContent = res.platform || "";
      if (videoBtn) {
        videoBtn.href = `https://www.youtube.com/results?search_query=${encodeURIComponent(res.title + " " + (res.platform || "") + " solution")}`;
      }

      updateProblemSectionVisibility();

      if (hintBtn && hintBox) {
        hintBtn.addEventListener("click", () => {
          hintBtn.disabled = true;
          hintBtn.textContent = "⏳ Generating hint...";
          const token = tokenInput.value.trim();

          chrome.runtime.sendMessage(
            {
              type: "GET_AI_HINT",
              token,
              problem: { title: res.title },
              platform: res.platform || "leetcode",
            },
            (hintRes) => {
              hintBtn.disabled = false;
              hintBtn.textContent = "💡 Get AI Hint";
              hintBox.style.display = "block";
              if (hintRes?.ok && hintRes.hint) {
                hintBox.innerHTML = `<strong>💡 Hint:</strong><br/>${hintRes.hint.replace(/\n/g, '<br/>')}`;
              } else if (hintRes?.needsKey) {
                hintBox.innerHTML = `<span style="color:#ef4444;">⚠️ AI Key Required:</span> Expand AI Settings below or visit dashboard to set your API key.`;
              } else {
                hintBox.textContent = hintRes?.error || "Could not generate hint.";
              }
            }
          );
        });
      }
    });
  });
} catch {}
