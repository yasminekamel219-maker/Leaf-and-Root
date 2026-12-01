/*
 * Leaf & Root: live Console + Network monitor for Chrome DevTools.
 *
 * HOW TO RUN
 *   1. Open the site, DevTools (F12) -> Console -> paste this whole file -> Enter.
 *   2. Use the site normally: every page, buttons, forms, sign in/out, cart, community...
 *      (It survives in-app navigation; a full page reload stops it, so paste it again after one.)
 *   3. When done, type  leafMonitor.report()  in the Console. The report is copied to your clipboard;
 *      paste it back to Claude. leafMonitor.stop() removes the hooks.
 *
 * It records: console errors/warnings, uncaught errors and promise rejections, CSP violations, and
 * every fetch/XHR with method, path, status and duration (failed, 4xx/5xx and slow ones flagged).
 * SAFETY: it never records request/response bodies, cookies or headers, and strips query strings
 * of anything that looks like a token.
 */
(() => {
  if (window.leafMonitor) { window.leafMonitor.stop(); }
  const started = Date.now();
  const events = [];
  const requests = [];
  const clean = (url) => {
    try {
      const u = new URL(url, location.origin);
      for (const key of [...u.searchParams.keys()]) if (/token|key|secret|password|session/i.test(key)) u.searchParams.set(key, "[hidden]");
      return u.origin === location.origin ? u.pathname + u.search : u.href;
    } catch { return String(url); }
  };
  const page = () => location.hash || location.pathname;
  const note = (kind, message) => events.push({ t: `${((Date.now() - started) / 1000).toFixed(1)}s`, page: page(), kind, message: String(message).slice(0, 300) });

  const original = { error: console.error, warn: console.warn, fetch: window.fetch, open: XMLHttpRequest.prototype.open, send: XMLHttpRequest.prototype.send };
  console.error = function (...args) { note("console.error", args.map(String).join(" ")); return original.error.apply(this, args); };
  console.warn = function (...args) { note("console.warn", args.map(String).join(" ")); return original.warn.apply(this, args); };
  const onError = (e) => note("uncaught error", `${e.message} @ ${clean(e.filename || "")}:${e.lineno || ""}`);
  const onRejection = (e) => note("unhandled rejection", e.reason && (e.reason.message || e.reason));
  // vercel.live is the Vercel toolbar (shown only to Vercel project members); the CSP blocking it is fine.
  const onCsp = (e) => !/vercel.live/.test(e.blockedURI || "") && note("CSP violation", `${e.violatedDirective} blocked ${clean(e.blockedURI || "inline")}`);
  const onResourceError = (e) => { const el = e.target; if (el && el !== window && (el.src || el.href)) note("resource failed", `${el.tagName} ${clean(el.src || el.href)}`); };
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  document.addEventListener("securitypolicyviolation", onCsp);
  window.addEventListener("error", onResourceError, true);

  window.fetch = async function (input, init = {}) {
    const method = (init.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    const url = clean(input instanceof Request ? input.url : input);
    const t0 = performance.now();
    try {
      const response = await original.fetch.apply(this, arguments);
      requests.push({ page: page(), method, url, status: response.status, ms: Math.round(performance.now() - t0) });
      return response;
    } catch (error) {
      // An aborted request (the app cancels fetches when you switch tabs or pages) is expected, not a failure.
      const aborted = error && error.name === "AbortError";
      requests.push({ page: page(), method, url, status: aborted ? "ABORTED" : "FAILED", ms: Math.round(performance.now() - t0), error: String(error).slice(0, 120) });
      throw error;
    }
  };
  XMLHttpRequest.prototype.open = function (method, url) { this.__leaf = { method: String(method).toUpperCase(), url: clean(url) }; return original.open.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function () {
    const t0 = performance.now();
    this.addEventListener("loadend", () => this.__leaf && requests.push({ page: page(), ...this.__leaf, status: this.status || "FAILED", ms: Math.round(performance.now() - t0) }));
    return original.send.apply(this, arguments);
  };

  window.leafMonitor = {
    report() {
      const problems = requests.filter((r) => r.status === "FAILED" || r.status >= 400 || r.ms > 1500)
        .map((r) => ({ ...r, flag: r.status === "FAILED" ? "network failure" : r.status >= 500 ? "server error" : r.status >= 400 ? "client error" : "slow" }));
      const byEndpoint = {};
      for (const r of requests) {
        const key = `${r.method} ${r.url.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id").split("?")[0]}`;
        const s = (byEndpoint[key] ||= { calls: 0, errors: 0, maxMs: 0 });
        s.calls += 1; if (r.status === "FAILED" || r.status >= 400) s.errors += 1; s.maxMs = Math.max(s.maxMs, r.ms);
      }
      const summary = { minutes: +((Date.now() - started) / 60000).toFixed(1), requests: requests.length, problemRequests: problems.length, consoleAndPageEvents: events.length };
      console.log(`%cLeaf & Root monitor: ${JSON.stringify(summary)}`, "font-weight:bold;font-size:14px");
      if (events.length) { console.log("Console / page events:"); console.table(events); }
      if (problems.length) { console.log("Problem requests (failed, 4xx/5xx or > 1.5 s):"); console.table(problems); }
      console.log("All endpoints:"); console.table(byEndpoint);
      const report = { site: location.origin, when: new Date().toISOString(), summary, events, problems, byEndpoint };
      if (typeof copy === "function") { copy(JSON.stringify(report, null, 2)); console.log("Report copied to clipboard. Paste it back to Claude."); }
      return report;
    },
    stop() {
      console.error = original.error; console.warn = original.warn; window.fetch = original.fetch;
      XMLHttpRequest.prototype.open = original.open; XMLHttpRequest.prototype.send = original.send;
      window.removeEventListener("error", onError); window.removeEventListener("unhandledrejection", onRejection);
      document.removeEventListener("securitypolicyviolation", onCsp); window.removeEventListener("error", onResourceError, true);
      delete window.leafMonitor;
      console.log("Leaf & Root monitor stopped.");
    },
  };
  console.log("%cLeaf & Root monitor is recording. Use the site, then run leafMonitor.report()", "font-weight:bold;color:#536848");
})();
