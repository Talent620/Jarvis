// JARVIS Bridge content script: reports the text selection of the page and answers the two
// page commands. It never reads anything else from the page.
(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  let last = "";
  let pending = null;
  document.addEventListener("selectionchange", () => {
    clearTimeout(pending);
    pending = setTimeout(() => {
      const text = String(document.getSelection() ?? "");
      if (text === last) return;
      last = text;
      try { api.runtime.sendMessage({ type: "selection", text: text.slice(0, 20000) }); } catch { /* extension reloaded */ }
    }, 200);
  });
  api.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg?.type === "gemini.state") {
      // Only a coarse state enum and counts; never the conversation text.
      if (location.hostname !== "gemini.google.com") { reply({ state: "unknown" }); return; }
      const vis = (el) => !!el && el.getClientRects().length > 0;
      const stop = Array.from(document.querySelectorAll("button")).some((b) => vis(b) && /(stop|zatrzymaj|przerwij)/i.test(b.getAttribute("aria-label") || ""));
      const input = vis(document.querySelector("rich-textarea, textarea, [contenteditable='true']"));
      const responses = document.querySelectorAll("model-response, message-content").length;
      let state = "unknown";
      if (stop) state = "generating";
      else if (input) state = responses > 0 ? "finished" : "waiting_for_prompt";
      reply({ state, responses });
      return;
    }
    if (msg?.type === "page.selection") { reply({ text: String(document.getSelection() ?? "") }); return; }
    if (msg?.type === "page.copySelection") {
      let ok = false;
      try { ok = document.execCommand("copy"); } catch { ok = false; }
      reply({ ok });
    }
  });
})();
