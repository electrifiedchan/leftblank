// Apply Copilot resume attach (content script, classic script, every frame).
// Runs only when you click "Attach" in the side panel. Puts one file into one
// resume box, exactly as if you had picked it, then checks it stayed. Never
// touches other file boxes, never clicks upload or submit buttons.
(() => {
  'use strict';
  if (globalThis.ApplyCopilotAttach) return;
  const ATTR = 'data-ac-id';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function fromBase64(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  /** file: { name, type, base64 }. Returns { ok, reason?, replaced? }. */
  async function attach(acid, file) {
    let el;
    try {
      el = document.querySelector(`[${ATTR}="${CSS.escape(String(acid))}"]`);
    } catch {
      el = null;
    }
    if (!el || el.tagName !== 'INPUT' || el.type !== 'file') return { ok: false, reason: 'The resume box is gone. Scan again.' };
    if (el.disabled) return { ok: false, reason: 'The resume box is disabled.' };
    const replaced = el.files && el.files.length ? el.files[0].name : '';
    const f = new File([fromBase64(file.base64)], file.name, { type: file.type || 'application/pdf', lastModified: Date.now() });
    const dt = new DataTransfer();
    dt.items.add(f);
    el.files = dt.files;
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    await sleep(800);
    // Some sites move the file out of the input after reading it; count the name on the page too.
    const box = el.closest('form, fieldset, section, [class*="upload" i], [class*="file" i], div') || document.body;
    const kept = (el.isConnected && el.files && el.files[0] && el.files[0].name === file.name) || (box.textContent || '').includes(file.name);
    return kept ? { ok: true, replaced } : { ok: false, reason: 'The site did not take the file. Drag it into the box yourself.' };
  }

  globalThis.ApplyCopilotAttach = Object.freeze({ attach });
})();
