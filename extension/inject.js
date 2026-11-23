// Runs in page context — intercepts fetch/XHR for submission check
(function () {
  if (window.__leetgeek_injected) return;
  window.__leetgeek_injected = true;
  console.log('[LeetGeek] inject.js active');

  let _lastSubmittedCode = null;
  let _lastSubmittedLang = null;

  function extractCodeFromBody(body) {
    if (!body) return null;
    try {
      if (typeof body === 'string') {
        const json = JSON.parse(body);
        return json.typed_code ?? json.code ?? json.source ?? json.query ?? null;
      }
    } catch {}
    return null;
  }

  function extractLangFromBody(body) {
    if (!body) return null;
    try {
      if (typeof body === 'string') {
        const json = JSON.parse(body);
        return json.lang ?? json.language ?? null;
      }
    } catch {}
    return null;
  }

  // Verdicts that count as a pass (case-insensitive) across judges.
  const ACCEPTED = new Set(["accepted", "ok", "success"]);
  const isAccepted = (m) => ACCEPTED.has(String(m || "").toLowerCase().trim());

  function extractStatus(data) {
    if (!data) return null;
    if (data.status_msg) return data.status_msg;
    if (data.statusDisplay) return data.statusDisplay;
    const codeMap = {
      10: "Accepted",
      11: "Wrong Answer",
      12: "Memory Limit Exceeded",
      13: "Output Limit Exceeded",
      14: "Time Limit Exceeded",
      15: "Runtime Error",
      16: "Internal Error",
      20: "Compile Error",
    };
    if (data.status_code && codeMap[data.status_code]) {
      return codeMap[data.status_code];
    }
    if (data.compile_error || data.full_compile_error) return "Compile Error";
    if (data.runtime_error || data.full_runtime_error) return "Runtime Error";
    return null;
  }

  function dispatchAccepted(submissionId) {
    window.dispatchEvent(new CustomEvent("__leetsync_accepted", {
      detail: { submissionId, code: _lastSubmittedCode, lang: _lastSubmittedLang },
    }));
  }

  function dispatchWrong(status) {
    window.dispatchEvent(new CustomEvent("__leetgeek_wrong", {
      detail: { status, code: _lastSubmittedCode, lang: _lastSubmittedLang },
    }));
  }

  const _fetch = window.fetch;
  window.fetch = async function (...args) {
    const url = typeof args[0] === "string" ? args[0] : (args[0]?.url ?? "");
    const body = args[1]?.body ?? null;

    if (url.includes("/submit/") || url.includes("/problems/")) {
      if (body) {
        const code = extractCodeFromBody(body);
        if (code && typeof code === 'string' && code.length > 10) _lastSubmittedCode = code;
        const lang = extractLangFromBody(body);
        if (lang) _lastSubmittedLang = lang;
      }
    }

    const res = await _fetch.apply(this, args);

    // REST check endpoint (supports both numeric submission IDs and test run IDs)
    const restMatch = url.match(/\/submissions\/detail\/([^/?#]+)\/check\/?/);
    if (restMatch) {
      res.clone().json().then((data) => {
        if (data?.state !== "SUCCESS" && data?.state !== "FAILURE" && data?.run_success === undefined && data?.status_code === undefined) return;
        const status = extractStatus(data);
        if (isAccepted(status)) {
          console.log('[LeetGeek] REST: Accepted', restMatch[1]);
          dispatchAccepted(restMatch[1]);
        } else if (status && status !== "Judging" && status !== "Pending" && status !== "Compiling") {
          console.log('[LeetGeek] REST: Failed verdict', status);
          dispatchWrong(status);
        }
      }).catch(() => {});
    }

    // GraphQL submissionDetail / submissionDetails / submissionProgress
    if (url.includes("/graphql")) {
      const bodyStr = args[1]?.body;
      if (typeof bodyStr === "string" && (bodyStr.includes("submissionDetail") || bodyStr.includes("submissionProgress") || bodyStr.includes("checkSubmissionStatus"))) {
        res.clone().json().then((data) => {
          const d = data?.data?.submissionDetail || data?.data?.submissionDetails || data?.data?.submissionProgress;
          if (!d) return;
          const status = extractStatus(d);
          const id = d.id || d.submissionId;
          if (isAccepted(status) && id) {
            console.log('[LeetGeek] GraphQL: Accepted', id);
            dispatchAccepted(String(id));
          } else if (status && status !== "Judging" && status !== "Pending" && status !== "Compiling") {
            console.log('[LeetGeek] GraphQL: Failed verdict', status);
            dispatchWrong(status);
          }
        }).catch(() => {});
      }
    }

    return res;
  };

  // XHR fallback
  const _open = XMLHttpRequest.prototype.open;
  const _send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__lc_url = url;
    return _open.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (body, ...args) {
    const url = this.__lc_url ?? "";
    if (url.includes("/submit/") && body) {
      const code = extractCodeFromBody(body);
      if (code && typeof code === 'string' && code.length > 10) _lastSubmittedCode = code;
      const lang = extractLangFromBody(body);
      if (lang) _lastSubmittedLang = lang;
    }

    this.addEventListener("load", function () {
      const match = url.match(/\/submissions\/detail\/([^/?#]+)\/check\/?/);
      if (!match) return;
      try {
        const data = JSON.parse(this.responseText);
        if (data?.state !== "SUCCESS" && data?.state !== "FAILURE" && data?.run_success === undefined && data?.status_code === undefined) return;
        const status = extractStatus(data);
        if (isAccepted(status)) {
          console.log('[LeetGeek] XHR: Accepted', match[1]);
          dispatchAccepted(match[1]);
        } else if (status && status !== "Judging" && status !== "Pending" && status !== "Compiling") {
          console.log('[LeetGeek] XHR: Failed verdict', status);
          dispatchWrong(status);
        }
      } catch {}
    });
    return _send.call(this, body, ...args);
  };
})();

