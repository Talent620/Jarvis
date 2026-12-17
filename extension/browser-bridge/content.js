// JARVIS Bridge & AETHER Universal Locator content script (Firefox / Chromium MV3).
// Zachowuje istniejące komendy (`gemini.state`, `page.selection`, `page.copySelection`)
// oraz dodaje bezpieczną lokalizację elementów DOM (`aether.locate`, `aether.highlight`, `aether.clearHighlight`)
// z pominięciem pól haseł i aktualizacją podświetlenia przy scroll/resize.
(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  let last = "";
  let pending = null;
  let highlightBox = null;
  let highlightTimer = null;
  let lastHighlightEl = null;

  function clearHighlight() {
    if (highlightTimer) {
      clearTimeout(highlightTimer);
      highlightTimer = null;
    }
    lastHighlightEl = null;
    if (highlightBox && highlightBox.parentNode) {
      highlightBox.parentNode.removeChild(highlightBox);
    }
    highlightBox = null;
  }

  function repositionHighlight() {
    if (!highlightBox || !lastHighlightEl || !lastHighlightEl.isConnected) return;
    const r = lastHighlightEl.getBoundingClientRect();
    highlightBox.style.left = `${Math.max(0, Math.round(r.left - 4))}px`;
    highlightBox.style.top = `${Math.max(0, Math.round(r.top - 4))}px`;
    highlightBox.style.width = `${Math.round(r.width + 8)}px`;
    highlightBox.style.height = `${Math.round(r.height + 8)}px`;
  }

  function showHighlight(el, ttlMs = 5000) {
    clearHighlight();
    if (!el || !el.getBoundingClientRect) return false;
    lastHighlightEl = el;
    const box = document.createElement("div");
    box.id = "jarvis-aether-dom-highlight";
    box.style.position = "fixed";
    box.style.pointerEvents = "none";
    box.style.zIndex = "2147483646";
    box.style.border = "2px solid #56cfe1";
    box.style.borderRadius = "6px";
    box.style.background = "rgba(86, 207, 225, 0.10)";
    box.style.boxSizing = "border-box";
    document.documentElement.appendChild(box);
    highlightBox = box;
    repositionHighlight();
    highlightTimer = setTimeout(clearHighlight, Math.max(800, Math.min(20000, Number(ttlMs) || 5000)));
    return true;
  }

  window.addEventListener("scroll", repositionHighlight, true);
  window.addEventListener("resize", repositionHighlight);

  function readWindowMetrics() {
    const winX = typeof window.mozInnerScreenX === "number" ? window.mozInnerScreenX : window.screenX;
    const winY = typeof window.mozInnerScreenY === "number" ? window.mozInnerScreenY : window.screenY;
    const chromeOffsetY = typeof window.mozInnerScreenY === "number" ? 0 : Math.max(0, window.outerHeight - window.innerHeight);
    return {
      dpr: window.devicePixelRatio || 1,
      scrollX: window.scrollX || 0,
      scrollY: window.scrollY || 0,
      winScreenX: winX || 0,
      winScreenY: winY || 0,
      chromeOffsetX: 0,
      chromeOffsetY,
    };
  }

  function locateDomElements(querySpec) {
    const textQuery = String(querySpec?.query || "").toLowerCase().trim();
    const nthIndex = Number.isInteger(querySpec?.ordinalIndex) ? Number(querySpec.ordinalIndex) : null;
    const selectors = "a, button, input:not([type='password']), select, textarea, [role='button'], [role='link'], [role='searchbox'], h1, h2, h3, li";
    const candidates = Array.from(document.querySelectorAll(selectors));
    const matches = [];

    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (el.closest("[type='password']")) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) continue;
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) continue;

      const label = (
        el.getAttribute("aria-label") ||
        el.getAttribute("placeholder") ||
        el.getAttribute("title") ||
        el.innerText ||
        el.textContent ||
        ""
      )
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 140);

      if (!label) continue;
      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute("role") || (tag === "a" ? "link" : tag === "button" ? "button" : tag === "input" ? "input" : tag);

      const okText = !textQuery || label.toLowerCase().indexOf(textQuery) >= 0;
      if (okText) {
        matches.push({
          el,
          label,
          role,
          rect: { x: Math.round(rect.left), y: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) },
        });
      }
      if (matches.length >= 25) break;
    }

    const picked = nthIndex !== null && nthIndex >= 0 && nthIndex < matches.length ? matches[nthIndex] : matches[0];
    if (picked && querySpec?.highlight !== false) {
      showHighlight(picked.el, querySpec?.ttlMs || 5000);
    }

    return {
      found: Boolean(picked),
      ambiguous: nthIndex === null && matches.length > 1 && Boolean(textQuery),
      metrics: readWindowMetrics(),
      picked: picked ? { label: picked.label, role: picked.role, rect: picked.rect } : null,
      candidates: matches.slice(0, 6).map((m) => ({ label: m.label, role: m.role, rect: m.rect })),
    };
  }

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
      return;
    }
    if (msg?.type === "aether.locate") {
      reply(locateDomElements(msg.params || {}));
      return;
    }
    if (msg?.type === "aether.clearHighlight") {
      clearHighlight();
      reply({ ok: true });
    }
  });
})();
