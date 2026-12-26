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

// Every element with data-act="name" calls actions.name(element).
export function on(root, actions) {
  root.addEventListener('click', e => {
    const target = e.target.closest('[data-act]');
    if (target && root.contains(target)) actions[target.dataset.act]?.(target);
  });
}

// One history entry per open screen, so the Android back button closes screens one by one.
const layers = [];
export function pushLayer(close) { layers.push(close); history.pushState(layers.length, ''); }
export const back = () => new Promise(done => {
  if (!layers.length) return done();
  addEventListener('popstate', () => done(), { once: true });
  history.back();
});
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
  node.addEventListener('click', e => { if (e.target === node) back(); });
  on(node, actions);
  return node;
}

export function toast(message) {
  $('.toast')?.remove();
  const node = el(`<div class="toast" role="status">${esc(message)}</div>`);
  document.body.append(node);
  setTimeout(() => node.remove(), 3000);
}

const defaults = { theme: 'rose', font: 'serif', size: 18, lang: 'en', volume: 'on', orient: 'auto', zones: 'normal', hyphen: 'auto', clean: 'off', line: 1.6, margin: 22, align: 'left', anim: 'slide', bright: 100, key: '', model: 'gemini-3.5-flash-lite' };
let saved = {};
try { saved = JSON.parse(localStorage.getItem('liboo-settings') || '{}'); } catch {}
export const settings = { ...defaults, ...saved };
export const saveSettings = () => localStorage.setItem('liboo-settings', JSON.stringify(settings));

// The Android part of the app. In a browser this does nothing.
export const native = (method, ...values) => window.LibooNative?.[method]?.(...values);

const PATHS = {
  back: 'M15 5l-7 7 7 7', close: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l4 4',
  sort: 'M8 4v16M4 8l4-4 4 4M16 20V4M12 16l4 4 4-4', more: 'M12 5h.01M12 12h.01M12 19h.01', bookmark: 'M7 4h10v16l-5-4-5 4z',
  library: 'M5 4h13v16H6a1 1 0 0 1-1-1zM5 17h13', cards: 'M4 8h16v11H4zM7 5h10', account: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M5 20c1-4 4-6 7-6s6 2 7 6',
  contents: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01', notes: 'M5 4h14v10l-6 6H5zM13 20v-6h6',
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
