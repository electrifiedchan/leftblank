// Pure helpers for scan results: merge per-frame results and group them for display.

export const KIND_LABEL = Object.freeze({
  text: 'Text',
  number: 'Number',
  date: 'Date',
  textarea: 'Essay',
  select: 'Dropdown',
  combo: 'Dropdown (search)',
  choice: 'Choice',
  file: 'File',
});

/**
 * Merge chrome.scripting.executeScript results ([{ frameId, result }]) into one scan.
 * Frames without fields are dropped, except the top frame. The top frame comes first.
 */
export function mergeFrameResults(injectionResults, { tabId, now = Date.now() } = {}) {
  const frames = [];
  for (const r of injectionResults || []) {
    const res = r && r.result;
    if (!res || !Array.isArray(res.fields)) continue;
    const isTop = r.frameId === 0 || res.isTop === true;
    if (!isTop && res.fields.length === 0) continue;
    frames.push({ frameId: r.frameId, url: String(res.url || ''), title: String(res.title || ''), isTop, hints: String(res.hints || ''), fields: res.fields });
  }
  frames.sort((a, b) => (a.isTop === b.isTop ? a.frameId - b.frameId : a.isTop ? -1 : 1));
  const top = frames.find((f) => f.isTop);
  const all = frames.flatMap((f) => f.fields);
  return {
    tabId,
    url: top ? top.url : frames[0]?.url || '',
    title: top ? top.title : '',
    scannedAt: now,
    frames,
    total: all.length,
    questions: frames.reduce((n, f) => n + groupForDisplay(f.fields).length, 0),
    required: frames.reduce((n, f) => n + groupForDisplay(f.fields).filter((g) => g.required).length, 0),
  };
}

/**
 * One display item per question: radios and checkboxes that share a question
 * collapse into one "choice" item that lists the option labels.
 */
export function groupForDisplay(fields) {
  const items = [];
  const groups = new Map();
  for (const f of fields || []) {
    if (f.kind !== 'choice') {
      items.push({ ...f, optionCount: (f.options || []).length });
      continue;
    }
    const key = `${f.type}|${f.label || f.name || f.acid}`;
    let g = groups.get(key);
    if (!g) {
      g = { ...f, choiceOptions: [], optionCount: 0, hasValue: false, required: false };
      groups.set(key, g);
      items.push(g);
    }
    g.choiceOptions.push(f.optionLabel || '(unlabelled option)');
    g.optionCount = g.choiceOptions.length;
    g.hasValue = g.hasValue || !!f.hasValue;
    g.required = g.required || !!f.required;
  }
  return items;
}

export function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}
