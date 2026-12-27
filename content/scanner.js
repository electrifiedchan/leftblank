// Apply Copilot field scanner (content script, classic script, runs in every frame).
// Ported from reference/prototype/lib/fields.js -> enumerateControls.
// Read-only: it tags controls with data-ac-id and returns descriptors. It never
// changes a value, focuses a field, clicks, or submits anything.
(() => {
  'use strict';
  if (globalThis.ApplyCopilotScanner) return;

  const ATTR = 'data-ac-id';
  const SKIP_TYPES = ['hidden', 'submit', 'button', 'image', 'reset', 'password', 'search'];
  const LABELISH = 'legend, label, .application-label, [class*="label" i], [class*="question-title" i], [class*="title" i], h3, h4, h5';

  const clean = (s) => (s || '').replace(/\u2731/g, '*').replace(/\s+/g, ' ').trim();
  const textOf = (el) => (el ? clean(el.innerText || el.textContent) : '');
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return (r.width > 0 || r.height > 0) && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const labelForId = (id) => {
    if (!id) return null;
    try {
      return document.querySelector(`label[for="${CSS.escape(id)}"]`);
    } catch {
      return null;
    }
  };

  // Question text near a control. Skips option labels (anything wrapping or pointing at an input).
  function containerLabel(el) {
    const group = el.closest('fieldset, [role=radiogroup], [role=group]');
    if (group) {
      const lg = group.querySelector('legend');
      const by = group.getAttribute('aria-labelledby');
      const t = clean((lg && textOf(lg)) || (by && by.split(/\s+/).map((id) => textOf(document.getElementById(id))).join(' ')) || group.getAttribute('aria-label'));
      if (t) return t;
    }
    let node = el.parentElement;
    for (let depth = 0; node && depth < 6; depth++, node = node.parentElement) {
      for (const c of node.querySelectorAll(LABELISH)) {
        if (c.contains(el) || c.querySelector('input, select, textarea')) continue;
        if (c.tagName === 'LABEL' && c.htmlFor) {
          const target = document.getElementById(c.htmlFor);
          // Skip labels of other controls, and option labels of radios/checkboxes.
          if (target && (target !== el || ['radio', 'checkbox'].includes(target.type))) continue;
        }
        // A label sitting next to a different control belongs to that control.
        const owner = c.parentElement;
        if (owner && owner !== node && !owner.contains(el) && owner.querySelector('input, select, textarea')) continue;
        const t = textOf(c);
        if (t && t.length < 400) return t;
      }
    }
    return '';
  }

  function labelFor(el) {
    const parts = [];
    const lb = el.getAttribute('aria-labelledby');
    if (lb) parts.push(lb.split(/\s+/).map((id) => textOf(document.getElementById(id))).join(' '));
    const forLabel = labelForId(el.id);
    if (forLabel) parts.push(textOf(forLabel));
    const wrap = el.closest('label');
    if (wrap && !['radio', 'checkbox'].includes(el.type)) parts.push(textOf(wrap));
    if (el.getAttribute('aria-label')) parts.push(el.getAttribute('aria-label'));
    const uniq = [];
    for (const p of parts.map(clean).filter(Boolean)) {
      const k = p.replace(/[*\s]+/g, '').toLowerCase();
      if (!uniq.some((u) => u.replace(/[*\s]+/g, '').toLowerCase() === k)) uniq.push(p);
    }
    let label = clean(uniq.join(' | '));
    if (['radio', 'checkbox'].includes(el.type)) {
      // The question, not the option text. A lone checkbox ("I agree to …") is its own question.
      label = containerLabel(el) || label || textOf(el.closest('label'));
    } else if (!label || el.type === 'file') {
      const c = containerLabel(el);
      if (c && !label.includes(c)) label = clean([c, label].filter(Boolean).join(' | '));
    }
    if (!label) label = clean(el.getAttribute('placeholder') || el.name || el.id || '');
    return label;
  }

  function kindOf(el, type) {
    const role = (el.getAttribute('role') || '').toLowerCase();
    const cls = typeof el.className === 'string' ? el.className : '';
    const isCombo = role === 'combobox' || el.getAttribute('aria-autocomplete') === 'list' || /select__input/.test(cls);
    if (type === 'file') return 'file';
    if (el.tagName === 'SELECT') return 'select';
    if (el.tagName === 'TEXTAREA') return 'textarea';
    if (type === 'radio' || type === 'checkbox') return 'choice';
    if (isCombo) return 'combo';
    if (type === 'number') return 'number';
    if (type === 'date') return 'date';
    return 'text';
  }

  function nextIdStart() {
    let max = 0;
    for (const el of document.querySelectorAll(`[${ATTR}]`)) max = Math.max(max, Number(el.getAttribute(ATTR)) || 0);
    return max + 1;
  }

  function scanFrame() {
    const fields = [];
    let next = nextIdStart();
    for (const el of document.querySelectorAll('input, textarea, select')) {
      const type = (el.getAttribute('type') || (el.tagName === 'SELECT' ? 'select' : el.tagName === 'TEXTAREA' ? 'textarea' : 'text')).toLowerCase();
      if (SKIP_TYPES.includes(type)) continue;
      if (type !== 'file' && !visible(el)) {
        // Custom radios/checkboxes hide the native input; keep them if their label is visible.
        const lab = el.closest('label') || labelForId(el.id);
        if (!(['radio', 'checkbox'].includes(type) && lab && visible(lab))) continue;
      }
      if (el.disabled || (el.readOnly && type !== 'file')) continue;
      // Hidden validation shadows (e.g. react-select's required input) are not real fields.
      if (!['file', 'radio', 'checkbox'].includes(type) && (el.getAttribute('aria-hidden') === 'true' || (el.tabIndex === -1 && getComputedStyle(el).opacity === '0'))) continue;

      let acid = el.getAttribute(ATTR);
      if (!acid) {
        acid = String(next++);
        el.setAttribute(ATTR, acid);
      }
      const kind = kindOf(el, type);
      const label = labelFor(el);
      const optionLabel = kind === 'choice' ? textOf(el.closest('label')) || textOf(labelForId(el.id)) || el.value || '' : '';
      const options = el.tagName === 'SELECT' ? [...el.options].slice(0, 400).map((o) => clean(o.text)) : [];
      fields.push({
        acid,
        kind,
        type,
        name: el.name || '',
        id: el.id || '',
        label,
        optionLabel,
        accept: el.getAttribute('accept') || '',
        required: !!(el.required || el.getAttribute('aria-required') === 'true' || /\*\s*$|\*\s*\|/.test(label)),
        hasValue: kind === 'choice' ? !!el.checked : kind === 'file' ? !!(el.files && el.files.length) : el.tagName === 'SELECT' ? el.selectedIndex > 0 : !!el.value,
        value: ['text', 'number', 'date', 'textarea'].includes(kind) ? String(el.value || '').slice(0, 4000) : '',
        placeholder: clean(el.getAttribute('placeholder')).slice(0, 120),
        maxLength: el.maxLength > 0 ? el.maxLength : 0,
        options,
      });
    }
    return {
      url: location.href,
      title: document.title || '',
      isTop: window === window.top,
      hints: pageHints(),
      fields,
    };
  }

  // Short text about the job (title, headings, location labels) used only to tell
  // remote from on-site. It is data, never instructions.
  function pageHints() {
    const bits = [document.title];
    for (const el of document.querySelectorAll('h1, h2, [class*="location" i], [data-qa*="location" i], [class*="workplace" i]')) {
      bits.push(textOf(el));
      if (bits.length > 8) break;
    }
    return clean(bits.join(' · ')).slice(0, 600);
  }

  // Scroll a scanned control into view and flash an outline. Does not focus or change it.
  function locate(acid) {
    let el = null;
    try {
      el = document.querySelector(`[${ATTR}="${CSS.escape(String(acid))}"]`);
    } catch {
      return false;
    }
    if (!el) return false;
    const target = ['radio', 'checkbox', 'file'].includes(el.type) ? el.closest('fieldset, li, div') || el : el;
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const prev = { outline: target.style.outline, offset: target.style.outlineOffset };
    target.style.outline = '3px solid #2563eb';
    target.style.outlineOffset = '2px';
    setTimeout(() => {
      target.style.outline = prev.outline;
      target.style.outlineOffset = prev.offset;
    }, 1800);
    return true;
  }

  globalThis.ApplyCopilotScanner = Object.freeze({ scanFrame, locate, ATTR });
})();
