// Icons drawn for this project. Two families:
//  - pixel(): 5x5 pixel-art status marks (crisp, terminal-flavoured)
//  - line icons: 24px stroke icons for actions
// Only static strings from this file are ever inserted as HTML.

const PIXEL_MAPS = {
  filled: ['.....', '....#', '#..#.', '.##..', '.....'],
  check: ['.###.', '#...#', '#.#.#', '#...#', '.###.'],
  needs: ['..#..', '..#..', '..#..', '.....', '..#..'],
  choose: ['.#.#.', '#...#', '..#..', '#...#', '.#.#.'],
  failed: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  pending: ['.....', '.....', '..#..', '.....', '.....'],
};

export function pixel(name, size = 15) {
  const map = PIXEL_MAPS[name] || PIXEL_MAPS.pending;
  const n = map.length;
  const c = size / n;
  let rects = '';
  map.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch === '#') rects += `<rect x="${(x * c + 0.35).toFixed(2)}" y="${(y * c + 0.35).toFixed(2)}" width="${(c - 0.7).toFixed(2)}" height="${(c - 0.7).toFixed(2)}" rx="0.6"/>`;
    });
  });
  return `<svg class="px" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" fill="currentColor" aria-hidden="true">${rects}</svg>`;
}

const line = (body) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  locate: line('<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>'),
  copy: line('<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.5"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>'),
  copied: line('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  undo: line('<path d="M9 14.5L4 9.5l5-5"/><path d="M4 9.5h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  settings: line('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  insert: line('<path d="M12 4v10.5"/><path d="M7.5 10l4.5 4.5 4.5-4.5"/><path d="M5 19.5h14"/>'),
  refresh: line('<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4.5v4.5h-4.5"/>'),
  chevron: line('<path d="M9 6l6 6-6 6"/>'),
  user: line('<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.3-3.6 4.2-5.5 7.5-5.5s6.2 1.9 7.5 5.5"/>'),
  chat: line('<path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 17H10l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5z"/><path d="M8 10h8M8 13h5"/>'),
  chip: line('<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9.5 2.5v3.5M14.5 2.5v3.5M9.5 18v3.5M14.5 18v3.5M2.5 9.5H6M2.5 14.5H6M18 9.5h3.5M18 14.5h3.5"/>'),
  lock: line('<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>'),
  trash: line('<path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l1 13h9l1-13"/>'),
  upload: line('<path d="M12 15V4.5"/><path d="M7.5 9L12 4.5 16.5 9"/><path d="M5 15.5V19h14v-3.5"/>'),
  download: line('<path d="M12 4.5V15"/><path d="M7.5 10.5L12 15l4.5-4.5"/><path d="M5 15.5V19h14v-3.5"/>'),
  paste: line('<rect x="6" y="4.5" width="12" height="16" rx="2"/><path d="M9.5 4.5V3h5v1.5"/><path d="M9 10h6M9 13.5h6M9 17h3.5"/>'),
  search: line('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>'),
  edit: line('<path d="M15.5 5l3.5 3.5L8.5 19H5v-3.5z"/>'),
  help: line('<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6"/><path d="M12 17h.01"/>'),
  bolt: line('<path d="M13 3L5.5 13.5H12L11 21l7.5-10.5H12z"/>'),
};

/** Parse one of our own static SVG strings into a node (no innerHTML). */
export function svgNode(markup) {
  // Parsed as XML, so the SVG namespace must be declared or nothing is drawn.
  const xml = /^<svg[^>]*\sxmlns=/.test(markup) ? markup : markup.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
  const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
  return document.importNode(doc.documentElement, true);
}

/** Replace an element's content with one of our SVG strings. */
export function setSvg(el, markup) {
  if (markup) el.replaceChildren(svgNode(markup));
  else el.replaceChildren();
}

/** Put an icon (and optional text label) into an element. Labels use textContent. */
export function setIcon(el, name, label) {
  setSvg(el, ICONS[name]);
  if (label !== undefined) {
    const span = document.createElement('span');
    span.textContent = label;
    el.append(span);
  }
}

/**
 * Dot-matrix progress bar (SVG string). parts: [{ state, n }] in display order.
 * Lit columns show each state's share; the rest is a faint grid with a few
 * scattered dots, like a build log. head: column index highlighted while working.
 */
export function dotMatrix(parts, { cols = 56, rows = 4, head = -1, total = 0 } = {}) {
  const sum = total || parts.reduce((s, p) => s + p.n, 0);
  const owner = new Array(cols).fill(null);
  if (sum > 0) {
    let at = 0;
    for (const p of parts) {
      const w = Math.round((p.n / sum) * cols);
      for (let i = 0; i < w && at < cols; i++) owner[at++] = p.state;
    }
  }
  const pitch = 4;
  const r = 1.05;
  let dots = '';
  for (let x = 0; x < cols; x++) {
    for (let y = 0; y < rows; y++) {
      const st = owner[x];
      const seed = Math.sin((x + 1) * 12.9898 + (y + 1) * 78.233) * 43758.5453;
      const rnd = seed - Math.floor(seed);
      let cls = st ? `d ${st}` : rnd > 0.93 ? 'd spark' : 'd off';
      if (head >= 0 && Math.abs(x - head) <= 1) cls = 'd head';
      dots += `<circle class="${cls}" cx="${x * pitch + 2}" cy="${y * pitch + 2}" r="${r}"/>`;
    }
  }
  return `<svg class="matrix" viewBox="0 0 ${cols * pitch} ${rows * pitch}" preserveAspectRatio="none" aria-hidden="true">${dots}</svg>`;
}
