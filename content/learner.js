// Apply Copilot learner (content script, classic script, every frame).
// After a fill or preview, watches the text fields the side panel listed. When YOU
// change one (a trusted change event: real typing, not a script), it asks the service
// worker to save the answer, then shows a small "Saved for next time · Undo" note.
(() => {
  'use strict';
  if (globalThis.ApplyCopilotLearner) return;

  const ATTR = 'data-ac-id';
  let watched = new Set();
  let listening = false;

  function onChange(ev) {
    if (!ev.isTrusted) return; // the site or our own filler, not you
    const el = ev.target;
    if (!el || !el.getAttribute) return;
    const acid = el.getAttribute(ATTR);
    if (!acid || !watched.has(acid)) return;
    if (el.type === 'password') return;
    // Empty is sent too: erasing something we filled is a correction.
    const value = String(el.value || '').trim();
    chrome.runtime
      .sendMessage({ type: 'learn-answer', acid, value })
      .then((r) => {
        if (!r) return;
        if (r.ok) toast(r.updated ? 'Updated your saved answer' : 'Saved for next time', r.id);
        else if (r.reason && !r.silent) toast(r.reason, null);
      })
      .catch(() => {});
  }

  /** acids: the scanned text fields that may be learned on this frame. */
  function watch(acids) {
    watched = new Set((acids || []).map(String));
    if (!listening && watched.size) {
      document.addEventListener('change', onChange, true);
      listening = true;
    }
    if (listening && !watched.size) stop();
    return watched.size;
  }

  function stop() {
    document.removeEventListener('change', onChange, true);
    listening = false;
    watched = new Set();
  }

  // ---- Toast (closed shadow root, bottom-left so it never covers the page button) ----
  let host = null;
  let timer = 0;
  function toast(text, id) {
    if (!host) {
      host = document.createElement('apply-copilot-toast');
      host.id = 'apply-copilot-toast';
      Object.assign(host.style, { position: 'fixed', left: '18px', bottom: '18px', zIndex: '2147483646', display: 'block' });
      const root = host.attachShadow({ mode: 'closed' });
      root.innerHTML = `
        <style>
          :host { all: initial; }
          .t { display: flex; align-items: center; gap: 12px; background: #111827; color: #f9fafb; padding: 8px 12px;
               border-radius: 8px; font: 500 13px/1.3 system-ui, sans-serif; box-shadow: 0 4px 14px rgba(0,0,0,.25); max-width: 360px; }
          button { all: unset; cursor: pointer; color: #93c5fd; font-weight: 600; padding: 2px 4px; border-radius: 4px; }
          button:focus-visible { outline: 2px solid #93c5fd; }
          [hidden] { display: none !important; }
        </style>
        <div class="t" role="status" aria-live="polite"><span class="msg"></span><button type="button" class="undo">Undo</button></div>`;
      host._msg = root.querySelector('.msg');
      host._undo = root.querySelector('.undo');
      host._undo.addEventListener('click', (ev) => {
        if (!ev.isTrusted) return;
        const lid = host._undo.dataset.id;
        if (!lid) return;
        chrome.runtime.sendMessage({ type: 'unlearn-answer', id: lid }).catch(() => {});
        host._msg.textContent = 'Not saved';
        host._undo.hidden = true;
        clearTimeout(timer);
        timer = setTimeout(() => host.remove(), 2500);
      });
    }
    host._msg.textContent = text;
    host._undo.hidden = !id;
    host._undo.dataset.id = id || '';
    (document.body || document.documentElement).appendChild(host);
    clearTimeout(timer);
    timer = setTimeout(() => host && host.remove(), 6000);
  }

  globalThis.ApplyCopilotLearner = Object.freeze({ watch, stop });
})();
