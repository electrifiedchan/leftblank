// LeftBlank skills adder (content script, classic script, every frame).
// Runs ONLY when you click "Add skills" in the side panel, and only inside that one
// skills box. For each skill it types the name, triggers the site's search (Enter in
// the search box, as Workday needs; untrusted key events never submit a form), waits
// for the site's list, clicks an option only when its name matches exactly, and checks
// that a tag appeared. Every step has a timeout, so it cannot get stuck. It stops when
// you type or click on the page yourself, or press Stop in the panel.
(() => {
  'use strict';
  if (globalThis.ApplyCopilotSkills) return;

  const ATTR = 'data-ac-id';
  const BOX_SEL = '[data-automation-id="multiSelectContainer"], [data-uxi-widget-type="multiselect"], [data-automation-id^="formField-"], [class*="select__control" i], [class*="multiselect" i], [class*="tag-input" i], [class*="tags-input" i], [data-ac-skills-box]';
  const PILL_SEL = '[data-automation-id="selectedItem"], [data-automation-id="selectedItemList"] > li, [class*="multi-value" i], [class*="multiValue" i], [class*="pill" i], [class*="chip" i], [class*="tag" i]:not([class*="tag-input" i]):not([class*="tags-input" i])';
  const OPTION_SEL = '[data-automation-id="promptOption"], [role="option"], [role="listbox"] li, .select2-results__option, [class*="__option" i]';
  const EMPTY_ROW = /^\s*$|^(loading|searching)\b|^no (results?|matches|items|options|data|suggestions)\b|nothing found|^type to search/i;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const key = (s) => clean(s).toLowerCase().replace(/[^a-z0-9+#]/g, '');

  let run = null; // { stop: bool, reason }

  const shown = (el) => {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return (r.width > 0 || r.height > 0) && s.visibility !== 'hidden' && s.display !== 'none';
  };

  function fire(el, type, Ctor = Event, init = {}) {
    el.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, composed: true, ...init }));
  }
  function pointerTap(el) {
    const r = el.getBoundingClientRect();
    const xy = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      fire(el, t, t.startsWith('pointer') ? PointerEvent : MouseEvent, { ...xy, button: 0, buttons: t.endsWith('down') ? 1 : 0 });
    }
  }
  function setNative(el, value) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, value);
    fire(el, 'input', InputEvent, { inputType: value ? 'insertText' : 'deleteContentBackward', data: value || null });
  }
  function pressKey(el, k, code, keyCode) {
    for (const t of ['keydown', 'keypress', 'keyup']) fire(el, t, KeyboardEvent, { key: k, code, keyCode, which: keyCode });
  }

  function findBox(input) {
    return input.closest(BOX_SEL) || input.parentElement?.parentElement || input.parentElement || document.body;
  }

  /** Tags already in the box (skill names), so we never add one twice. */
  function pills(box, input) {
    const out = [];
    for (const n of box.querySelectorAll(PILL_SEL)) {
      if (n === input || n.contains(input) || !shown(n)) continue;
      if ([...box.querySelectorAll(PILL_SEL)].some((m) => m !== n && n.contains(m) && m !== input && !m.contains(input))) continue; // keep innermost
      const label = n.querySelector('[data-automation-id="promptOption"]');
      const t = clean((label && (label.getAttribute('data-automation-label') || label.textContent)) || n.getAttribute('title') || n.textContent).replace(/\s*[×✕x]\s*$/i, '');
      if (t) out.push(t);
    }
    return out;
  }

  function visibleOptions(stale) {
    const all = [...document.querySelectorAll(OPTION_SEL)].filter((o) => shown(o) && !stale.has(o) && o.getAttribute('aria-disabled') !== 'true' && !EMPTY_ROW.test(clean(o.textContent)));
    return all.filter((o) => !all.some((x) => x !== o && o.contains(x))); // innermost choice only
  }

  function noResults(stale) {
    return [...document.querySelectorAll(OPTION_SEL)].some((o) => shown(o) && !stale.has(o) && /^no (results?|matches|items|options|data|suggestions)\b|nothing found/i.test(clean(o.textContent)));
  }

  function optionText(o) {
    return clean(o.getAttribute('data-automation-label') || o.getAttribute('aria-label') || o.textContent);
  }

  /** Re-find the input if the site re-drew it (Workday does after every pick). */
  function liveInput(ref) {
    if (ref.input.isConnected) return ref.input;
    const next = ref.box.isConnected ? ref.box.querySelector('input:not([type=hidden]):not([type=checkbox]):not([type=radio])') : null;
    if (next) {
      next.setAttribute(ATTR, ref.acid);
      ref.input = next;
    }
    return next;
  }

  function stopOnUser(ev) {
    if (run && ev.isTrusted) {
      run.stop = true;
      run.reason = 'You started typing or clicking, so it stopped.';
    }
  }

  /**
   * Add skills to the box that holds the input with data-ac-id = acid.
   * Returns { added:[], already:[], missing:[], failed:[], stopped, reason }.
   */
  async function add(acid, skills, { onProgress } = {}) {
    let input;
    try {
      input = document.querySelector(`[${ATTR}="${CSS.escape(String(acid))}"]`);
    } catch {
      input = null;
    }
    if (!input || input.tagName !== 'INPUT') return { error: 'Skills box not found. Scan again.' };
    if (run) return { error: 'Already adding skills.' };
    // Text already in the box and no tags: it is a typed list (or leftover search text).
    // Typing into it would wipe it, so stop.
    if (input.value.trim() && !pills(findBox(input), input).length)
      return { error: 'This box already has text in it. Clear it first, or use "Replace with my skills".' };
    run = { stop: false, reason: '' };
    const ref = { input, box: findBox(input), acid: String(acid) };
    const res = { added: [], already: [], missing: [], failed: [], stopped: false, reason: '' };
    const blockSubmit = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    document.addEventListener('submit', blockSubmit, true); // belt and braces: nothing submits while we work
    document.addEventListener('keydown', stopOnUser, true);
    document.addEventListener('mousedown', stopOnUser, true);
    const started = Date.now();
    try {
      const list = (skills || []).map(clean).filter(Boolean).slice(0, 60);
      for (let i = 0; i < list.length; i++) {
        if (run.stop || Date.now() - started > 180000) {
          res.stopped = true;
          res.reason = run.reason || (run.stop ? 'Stopped.' : 'Took too long, so it stopped.');
          break;
        }
        const skill = list[i];
        onProgress && onProgress({ done: i, total: list.length, current: skill });
        const el = liveInput(ref);
        if (!el) {
          res.failed.push(skill);
          res.reason = 'The skills box disappeared.';
          break;
        }
        const have = pills(ref.box, el).map(key);
        if (have.includes(key(skill))) {
          res.already.push(skill);
          continue;
        }
        const outcome = await addOne(ref, skill);
        res[outcome].push(skill);
      }
    } finally {
      const el = liveInput(ref);
      if (el && el.value) setNative(el, '');
      document.removeEventListener('submit', blockSubmit, true);
      document.removeEventListener('keydown', stopOnUser, true);
      document.removeEventListener('mousedown', stopOnUser, true);
      run = null;
    }
    onProgress && onProgress({ done: (skills || []).length, total: (skills || []).length, current: '' });
    return res;
  }

  /** One skill. Returns 'added' | 'missing' | 'failed'. Never waits more than ~5 s. */
  async function addOne(ref, skill) {
    let el = liveInput(ref);
    // Everything list-like already showing (including old "No results" rows from another box)
    // is ignored, so only this search's answer counts.
    const stale = new Set([...document.querySelectorAll(OPTION_SEL)].filter(shown));
    const before = pills(ref.box, el).length;
    el.focus({ preventScroll: true });
    setNative(el, skill);
    // Type-ahead boxes show options as you type; Workday-style boxes need Enter to search.
    let opts = (await waitFor(() => visibleOptions(stale), 700)) || [];
    if (!opts.length && !run.stop) {
      el = liveInput(ref);
      if (!el) return 'failed';
      pressKey(el, 'Enter', 'Enter', 13);
      const got = await waitFor(() => {
        const o = visibleOptions(stale);
        if (o.length) return o;
        if (noResults(stale)) return 'none'; // the site said "No Items." / "No results": move on now
        const e = liveInput(ref);
        return e && pills(ref.box, e).length > before ? 'tag' : null; // free-text tag box: Enter made the tag
      }, 3000);
      if (got === 'tag') {
        clear(ref);
        return 'added';
      }
      opts = Array.isArray(got) ? got : [];
    }
    if (run.stop) return 'failed';
    const match = opts.find((o) => key(optionText(o)) === key(skill)) || opts.find((o) => key(optionText(o).replace(/\s*\(.*\)$/, '')) === key(skill));
    if (!match) {
      clear(ref);
      return 'missing';
    }
    pointerTap(match);
    const ok = await waitFor(() => {
      const e3 = liveInput(ref);
      return e3 && (pills(ref.box, e3).length > before || pills(ref.box, e3).map(key).includes(key(skill)));
    }, 1500);
    if (!ok) {
      // Some lists (Workday) pick through the checkbox in the row.
      const cb = match.querySelector('input[type="checkbox"], [role="checkbox"]') || match.closest('[role="option"]')?.querySelector('input[type="checkbox"], [role="checkbox"]');
      if (cb) {
        pointerTap(cb);
        const ok2 = await waitFor(() => {
          const e4 = liveInput(ref);
          return e4 && pills(ref.box, e4).length > before;
        }, 1200);
        clear(ref);
        return ok2 ? 'added' : 'failed';
      }
      clear(ref);
      return 'failed';
    }
    clear(ref);
    return 'added';
  }

  function clear(ref) {
    const el = liveInput(ref);
    if (el && el.value) setNative(el, '');
  }

  async function waitFor(fn, ms) {
    const end = Date.now() + ms;
    let v = fn();
    while ((!v || (Array.isArray(v) && !v.length)) && Date.now() < end && !(run && run.stop)) {
      await sleep(100);
      v = fn();
    }
    return v; // false/empty when it timed out; callers check
  }

  function stop() {
    if (run) {
      run.stop = true;
      run.reason = 'Stopped.';
    }
    return !!run;
  }

  globalThis.ApplyCopilotSkills = Object.freeze({ add, stop });
})();
