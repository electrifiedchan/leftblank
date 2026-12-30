// LeftBlank filler (content script, classic script, every frame).
// Types values into EMPTY text fields only, using the native value setter plus
// input/change events so React/Vue/Angular register the change. Never clicks,
// never focuses, never presses keys, never submits, never touches dropdowns,
// radios, checkboxes or files. Keeps a snapshot so "Undo fill" can restore it.
(() => {
  'use strict';
  if (globalThis.ApplyCopilotFiller) return;

  const ATTR = 'data-ac-id';
  const STATE_ATTR = 'data-ac-state';
  const TEXT_TAGS = new Set(['INPUT', 'TEXTAREA']);
  const TEXT_TYPES = new Set(['text', 'email', 'tel', 'url', 'number', 'date', 'textarea', '']);
  const STYLE = {
    filled: '2px solid #16a34a',
    check: '2px dashed #2563eb',
    needs: '3px solid #d97706',
    choose: '2px dotted #6b7280',
    failed: '3px double #dc2626',
  };

  const filled = new Map(); // acid -> { el, before, value }
  const painted = new Map(); // element -> previous outline styles

  const byId = (acid) => {
    try {
      return document.querySelector(`[${ATTR}="${CSS.escape(String(acid))}"]`);
    } catch {
      return null;
    }
  };

  function setNativeValue(el, value) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function paintTarget(el) {
    return ['radio', 'checkbox', 'file'].includes(el.type) ? el.closest('fieldset, [role=radiogroup], [role=group], li, div') || el : el;
  }

  function paint(el, state) {
    const t = paintTarget(el);
    if (!painted.has(t)) painted.set(t, { outline: t.style.outline, offset: t.style.outlineOffset });
    t.style.outline = STYLE[state] || '';
    t.style.outlineOffset = '2px';
    t.setAttribute(STATE_ATTR, state);
  }

  function unpaintAll() {
    for (const [t, prev] of painted) {
      t.style.outline = prev.outline;
      t.style.outlineOffset = prev.offset;
      t.removeAttribute(STATE_ATTR);
    }
    painted.clear();
  }

  /**
   * items: [{ acid, state, value?, fill? }]
   * Fills items with fill=true when the field is a text field and still empty.
   * Paints every item. Returns [{ acid, ok, state, reason? }].
   */
  function apply(items) {
    const out = [];
    for (const it of items || []) {
      const el = byId(it.acid);
      if (!el) {
        out.push({ acid: it.acid, ok: false, state: 'failed', reason: 'The field disappeared. Scan again.' });
        continue;
      }
      if (!it.fill) {
        paint(el, it.state);
        out.push({ acid: it.acid, ok: true, state: it.state });
        continue;
      }
      const type = (el.getAttribute('type') || '').toLowerCase();
      const isText = TEXT_TAGS.has(el.tagName) && (el.tagName === 'TEXTAREA' || TEXT_TYPES.has(type));
      const role = (el.getAttribute('role') || '').toLowerCase();
      if (!isText || role === 'combobox' || el.disabled || el.readOnly) {
        paint(el, 'choose');
        out.push({ acid: it.acid, ok: false, state: 'choose', reason: 'Not a plain text field. Fill it yourself.' });
        continue;
      }
      if (el.value) {
        paint(el, 'check');
        out.push({ acid: it.acid, ok: false, state: 'check', reason: 'Already has a value. Kept as is.' });
        continue;
      }
      const value = String(it.value ?? '');
      setNativeValue(el, value);
      if (el.value === value) {
        filled.set(String(it.acid), { el, before: '', value });
        paint(el, it.state);
        out.push({ acid: it.acid, ok: true, state: it.state });
      } else {
        paint(el, 'failed');
        out.push({ acid: it.acid, ok: false, state: 'failed', reason: 'The site did not accept the value.' });
      }
    }
    return out;
  }

  /** Re-read filled fields after the page settles; reports ones the site reset. */
  function verify() {
    const out = [];
    for (const [acid, f] of filled) {
      if (!f.el.isConnected) out.push({ acid, ok: false, state: 'failed', reason: 'The site re-drew this field. Scan again.' });
      else if (f.el.value !== f.value) {
        if (f.el.value === '') {
          paint(f.el, 'failed');
          out.push({ acid, ok: false, state: 'failed', reason: 'The site cleared the value.' });
        } else out.push({ acid, ok: true, state: 'edited' }); // you (or the site) changed it: yours wins
      }
    }
    return out;
  }

  /** Put back what was there before, but never undo an edit you made afterwards. */
  function undo() {
    let restored = 0;
    let kept = 0;
    for (const f of filled.values()) {
      if (f.el.isConnected && f.el.value === f.value) {
        setNativeValue(f.el, f.before);
        restored++;
      } else kept++;
    }
    filled.clear();
    unpaintAll();
    return { restored, kept };
  }

  /** You clicked "Replace with my skills": the only time a value already on the page is
   *  replaced. The old value is kept, so "Undo fill" puts it back. */
  function replaceValue(acid, value) {
    const el = byId(acid);
    if (!el || !TEXT_TAGS.has(el.tagName) || el.disabled || el.readOnly) return { ok: false, reason: 'The box is gone or locked. Scan again.' };
    const before = el.value;
    setNativeValue(el, String(value));
    if (el.value !== String(value)) return { ok: false, reason: 'The site did not accept the new list.' };
    filled.set(String(acid), { el, before, value: String(value) });
    paint(el, 'filled');
    return { ok: true, before };
  }

  /** Type one value the user approved in the side panel ("Use"). Same rules: empty text fields only. */
  function useValue(acid, value) {
    const [r] = apply([{ acid, state: 'filled', value, fill: true }]);
    return r;
  }

  globalThis.ApplyCopilotFiller = Object.freeze({ apply, verify, undo, useValue, replaceValue });
})();
