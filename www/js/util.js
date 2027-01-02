// Shared helpers: safe HTML templates, back-button handling, bottom sheets, settings.
export const $ = (selector, root = document) => root.querySelector(selector);
export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const today = () => new Date().toLocaleDateString('en-CA');

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

// Errors never leave the app stuck or silent: the reader sees a short message,
// and the details are kept on the phone so they can be copied from Account.
export const friendly = message => Object.assign(new Error(message), { friendly: true });
let lastReport = 0;
// A line for the error report that shows nothing on screen.
export function note(line) {
  try {
    const list = JSON.parse(localStorage.getItem('liboo-errors') || '[]');
    list.unshift(`${new Date().toISOString()} ${line}`.slice(0, 700));
    localStorage.setItem('liboo-errors', JSON.stringify(list.slice(0, 30)));
  } catch {}
}
export function report(error) {
  console.error(error);
  note(`${error?.message || error}\n${error?.stack || ''}`);
  if (Date.now() - lastReport < 3000) return;
  lastReport = Date.now();
  toast(error?.friendly ? error.message : error?.name === 'QuotaExceededError' ? 'The phone is out of storage space.' : 'Something went wrong. Please try again.');
}
addEventListener('error', e => e.error && report(e.error));
addEventListener('unhandledrejection', e => { if (e.reason?.name !== 'AbortError') report(e.reason); });

// Every element with data-act="name" calls actions.name(element).
// A button that is still working ignores further taps, so a double tap cannot do a thing twice.
const working = new WeakSet();
export function on(root, actions) {
  root.addEventListener('click', async e => {
    const target = e.target.closest('[data-act]');
    if (!target || !root.contains(target) || working.has(target)) return;
    try {
      const result = actions[target.dataset.act]?.(target);
      if (result?.then) { working.add(target); await result; }
    } catch (error) {
      report(error);
    } finally {
      working.delete(target);
    }
  });
}

// One history entry per open screen, so the Android back button closes screens one by one.
const layers = [];
export function pushLayer(close) { layers.push(close); history.pushState(layers.length, ''); }
let leaving;                       // asking twice before the screen has closed still closes only one
export const back = () => leaving ||= new Promise(done => {
  if (!layers.length) return done();
  addEventListener('popstate', () => done(), { once: true });
  setTimeout(done, 700);
  history.back();
}).then(() => { leaving = null; });
addEventListener('popstate', () => layers.pop()?.());

export function screen(html, onClose) {
  const node = el(`<section class="screen">${html}</section>`);
  document.body.append(node);
  pushLayer(() => { node.remove(); onClose?.(); });
  return node;
}

let sheetNode;
export function sheet(html, actions = {}) {
  const node = el(`<div class="scrim"><div class="sheet">${html}</div></div>`);
  if (sheetNode) sheetNode.replaceWith(node);
  else pushLayer(() => { sheetNode.remove(); sheetNode = null; });
  sheetNode = node;
  document.body.append(node);
  // Close only when the touch both starts and ends outside the sheet, so the tap that opened it cannot close it.
  let outside = false;
  node.addEventListener('pointerdown', e => { outside = e.target === node; });
  node.addEventListener('click', e => { if (outside && e.target === node) back(); });
  on(node, actions);
  return node;
}

// True when no other screen or sheet lies over this one.
export const onTop = node => [...document.querySelectorAll('.screen, .scrim')].at(-1) === node;

export function toast(message) {
  $('.toast')?.remove();
  const node = el(`<div class="toast" role="status">${esc(message)}</div>`);
  document.body.append(node);
  setTimeout(() => node.remove(), 3000);
}

const defaults = { theme: 'rose', oldbook: 'off', font: 'classic', size: 18, lang: 'en', autobright: 'on', volume: 'on', orient: 'auto', zones: 'normal', hyphen: 'auto', bookstyle: 'off', wishes: 'on', clean: 'off', line: 1.6, margin: 22, align: 'left', anim: 'slide', bright: 100, key: '', model: 'gemini-3.5-flash-lite' };
let saved = {};
try { saved = JSON.parse(localStorage.getItem('liboo-settings') || '{}'); } catch {}
export const settings = { ...defaults, ...saved };
if (settings.lang !== 'ta') settings.lang = 'en';      // Sinhala was removed from the list
// Lora, Inter and Mukta Malar were removed from the font list; Old book, Mint and Night blue from the theme row.
if (['serif', 'sans', 'mukta'].includes(settings.font)) settings.font = 'classic';
if (settings.theme === 'oldbook') { settings.theme = 'parchment'; settings.oldbook = 'on'; }
if (settings.theme === 'mint') settings.theme = 'white';
if (settings.theme === 'navy') settings.theme = 'dark';
export const saveSettings = () => { try { localStorage.setItem('liboo-settings', JSON.stringify(settings)); } catch {} };

// The Android part of the app. In a browser this does nothing.
export const native = (method, ...values) => window.LibooNative?.[method]?.(...values);

const PATHS = {
  back: 'M15 5l-7 7 7 7', close: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l4 4',
  sort: 'M8 4v16M4 8l4-4 4 4M16 20V4M12 16l4 4 4-4', more: 'M12 5h.01M12 12h.01M12 19h.01', bookmark: 'M7 4h10v16l-5-4-5 4z',
  library: 'M5 4h13v16H6a1 1 0 0 1-1-1zM5 17h13', cards: 'M4 8h16v11H4zM7 5h10', account: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M5 20c1-4 4-6 7-6s6 2 7 6',
  contents: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01', notes: 'M5 4h14v10l-6 6H5zM13 20v-6h6',
  undo: 'M9 7L5 11l4 4M5 11h9a5 5 0 0 1 0 10h-3', text: 'M5 6h14M12 6v13', layout: 'M5 4h14v16H5zM9 8h6M9 12h6M9 16h4',
  touch: 'M9 11V5a2 2 0 0 1 4 0v6l5 1.500v4L16 21h-5l-5-6 2-1.500z', sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.500 1.500M17.500 17.500L19 19M19 5l-1.500 1.500M6.500 17.500L5 19',
  left: 'M4 6h16M4 10h10M4 14h16M4 18h10', justify: 'M4 6h16M4 10h16M4 14h16M4 18h16', rotate: 'M20 12a8 8 0 1 1-3-6.200M20 4v5h-5',
  portrait: 'M7 3h10v18H7z', landscape: 'M3 7h18v10H3z', camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 10a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7',
  translate: 'M4 5h9M8.500 3v2M11 5c-1 5-4 8-7 9M6 9c1 2 3 4 6 5M13 21l4-10 4 10M14.500 17.500h5', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', share: 'M18 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4M6 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4M18 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4M8 11l8-4M8 13l8 4',
  pen: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3', note: 'M5 4h14v10l-6 6H5zM13 20v-6h6', info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 11v6M12 7.500h.01',
  shelf: 'M5 20V8h3v12M11 20V4h3v16M17 20v-9h3v9M3 20h19', check: 'M5 12l5 5L19 7', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', scan: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M7 12h10',
};
export const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;

export function zoom(src, label) {
  const node = screen(`<button class="ib" aria-label="Close">${icon('close')}</button><div class="zoombox"><img src="${esc(src)}" alt="${esc(label)}"></div>`);
  node.classList.add('zoom');
  $('button', node).onclick = back;
  const img = $('img', node);
  let scale = 1;
  img.onclick = () => { scale = scale === 1 ? 2.5 : 1; img.style.width = scale * 100 + '%'; };
}

// Fonts the reader added from their own files.
export async function loadFont(font) {
  document.fonts.add(await new FontFace(font.name, font.data).load());
}
