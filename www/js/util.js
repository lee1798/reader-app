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

const defaults = { theme: 'rose', font: 'serif', size: 18, line: 1.6, margin: 22, align: 'left', anim: 'slide', bright: 100, key: '', model: 'gemini-3.5-flash-lite' };
let saved = {};
try { saved = JSON.parse(localStorage.getItem('gist-settings') || '{}'); } catch {}
export const settings = { ...defaults, ...saved };
export const saveSettings = () => localStorage.setItem('gist-settings', JSON.stringify(settings));
