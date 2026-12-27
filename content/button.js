// Floating "Autofill this page" button (content script, classic script).
// Milestone 1: the button scans the page and opens the side panel. It fills nothing.
(() => {
  'use strict';
  if (globalThis.__applyCopilotButton) return;
  globalThis.__applyCopilotButton = true;

  // Top frame only, plus Greenhouse forms embedded on a company site (where the top
  // page has no Apply Copilot button of its own).
  const ATS_HOST = /(^|\.)greenhouse\.io$|^jobs\.ashbyhq\.com$|^jobs\.lever\.co$|^apply\.workable\.com$|(^|\.)keka\.com$|(^|\.)myworkday(jobs|site)\.com$/;
  // Chrome has ancestorOrigins; Firefox doesn't, so fall back to the embedding page (referrer).
  const ancestors = location.ancestorOrigins ? [...location.ancestorOrigins] : document.referrer ? [document.referrer] : [];
  const topHost = (() => {
    try {
      return new URL(ancestors[ancestors.length - 1]).hostname;
    } catch {
      return '';
    }
  })();
  const isEmbeddedForm = window !== window.top && /\/embed\/job_app/.test(location.pathname) && topHost && !ATS_HOST.test(topHost);
  if (window !== window.top && !isEmbeddedForm) return;

  const LABEL = 'Autofill this page';
  const host = document.createElement('apply-copilot-button');
  host.id = 'apply-copilot-root';
  Object.assign(host.style, { position: 'fixed', right: '18px', bottom: '18px', zIndex: '2147483646', display: 'block' });
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      .wrap { position: relative; font: 600 13px/1.2 system-ui, -apple-system, "Segoe UI", sans-serif; }
      button.main {
        all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 8px;
        background: #1d4ed8; color: #fff; padding: 10px 14px; border-radius: 999px;
        box-shadow: 0 4px 14px rgba(0,0,0,.25); white-space: nowrap;
      }
      button.main:hover { background: #1e40af; }
      button.main:focus-visible { outline: 3px solid #93c5fd; outline-offset: 2px; }
      button.main[disabled] { opacity: .7; cursor: progress; }
      .dot { width: 8px; height: 8px; border-radius: 50%; background: #f59e0b; }
      button.close {
        all: unset; cursor: pointer; position: absolute; top: -8px; right: -8px; width: 18px; height: 18px;
        border-radius: 50%; background: #111827; color: #fff; font: 700 11px/18px system-ui; text-align: center;
      }
      .note {
        position: absolute; right: 0; bottom: calc(100% + 8px); width: 240px; background: #111827; color: #f9fafb;
        font: 400 12px/1.4 system-ui, sans-serif; padding: 8px 10px; border-radius: 8px; display: none;
      }
      .note.show { display: block; }
    </style>
    <div class="wrap">
      <div class="note" role="status" aria-live="polite"></div>
      <button class="main" type="button" title="Apply Copilot: fill empty fields from your profile. Never submits."><span class="dot"></span><span class="txt"></span></button>
      <button class="close" type="button" title="Hide for this page" aria-label="Hide Apply Copilot button">×</button>
    </div>`;
  const main = root.querySelector('button.main');
  const txt = root.querySelector('.txt');
  const note = root.querySelector('.note');
  txt.textContent = LABEL;

  let noteTimer = 0;
  function showNote(text) {
    note.textContent = text;
    note.classList.add('show');
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => note.classList.remove('show'), 6000);
  }

  main.addEventListener('click', async (ev) => {
    if (!ev.isTrusted) return; // page scripts cannot drive the button
    ev.preventDefault();
    ev.stopPropagation();
    main.disabled = true;
    txt.textContent = 'Filling…';
    try {
      const r = await chrome.runtime.sendMessage({ type: 'fill-page' });
      if (!r || !r.ok) {
        showNote((r && r.error) || 'Could not fill this page.');
      } else {
        const c = r.plan.counts;
        const typed = r.plan.items.filter((i) => i.done).length;
        const panel = r.panelOpened ? '' : ' Click the Apply Copilot toolbar icon to see the list.';
        showNote(`Filled ${typed}. ${c.needs} need you, ${c.choose} for you to choose. Nothing was submitted.${panel}`);
      }
    } catch (e) {
      showNote(/context invalidated/i.test(String(e && e.message)) ? 'Apply Copilot was reloaded. Refresh this page.' : 'Could not fill this page.');
    } finally {
      main.disabled = false;
      txt.textContent = LABEL;
    }
  });

  root.querySelector('button.close').addEventListener('click', (ev) => {
    if (!ev.isTrusted) return;
    ev.stopPropagation();
    host.remove();
  });

  const mount = () => (document.body || document.documentElement).appendChild(host);
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount, { once: true });
})();
