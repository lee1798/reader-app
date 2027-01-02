// Phone storage: file manager, whole-phone scan and folder-linked shelves (Android app only).
import * as db from './db.js';
import { $, esc, on, screen, back, toast, icon, loadFont } from './util.js';

const BOOKS = ['epub', 'mobi', 'azw', 'azw3', 'pdf', 'txt', 'html', 'htm'], FONTS = ['ttf', 'otf'];
const ext = name => name.split('.').pop().toLowerCase();
export const hasStorage = () => Boolean(window.LibooNative?.list);
const list = path => JSON.parse(window.LibooNative.list(path));
const roots = () => JSON.parse(window.LibooNative.roots());

export async function readFile({ path, name }) {
  const url = window.Capacitor.convertFileSrc(path.split('/').map(encodeURIComponent).join('/'));
  const response = await fetch(url);
  if (!response.ok) throw new Error('The file could not be read.');
  return Object.assign(new File([await response.blob()], name), { path });   // the path lets the book be shared later
}

function allowed() {
  if (!hasStorage()) { toast('This works only in the Android app.'); return false; }
  if (window.LibooNative.hasFileAccess()) return true;
  toast('Allow file access for Liboo, then come back and try again.');
  window.LibooNative.requestFileAccess();
  return false;
}

// onPick receives the chosen files. With pickFolder, it receives one folder path instead.
export function browse(onPick, { pickFolder = false } = {}) {
  if (!allowed()) return;
  const places = roots();
  let path = places[0].path, home = path, items = [];
  const picked = new Map(), types = new Set(['epub', 'mobi', 'pdf']);
  const node = screen('');
  function draw() {
    items = list(path)
      .filter(f => !f.name.startsWith('.') && (f.dir || (!pickFolder && types.has(ext(f.name) === 'htm' ? 'html' : ext(f.name)))))
      .sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name));
    node.innerHTML = `<div class="head"><button class="ib" data-act="up" aria-label="Back">${icon('back')}</button><h1>${pickFolder ? 'Choose a folder' : 'Browse files'}</h1></div>
      <div class="body"><div class="chips">${places.map((p, i) => `<button class="chip ${p.path === home ? 'active' : ''}" data-act="place" data-i="${i}">${esc(p.name)}</button>`).join('')}</div>
      ${pickFolder ? '' : `<div class="chips">${['epub', 'mobi', 'pdf', 'txt', 'html'].map(t => `<button class="chip ${types.has(t) ? 'active' : ''}" data-act="type" data-t="${t}">${t.toUpperCase()}</button>`).join('')}</div>`}
      <small>${esc(path)}</small>
      ${items.map((f, i) => `<button class="row" data-act="item" data-i="${i}">${f.dir ? '<span class="check">▸</span>' : `<span class="check">${picked.has(f.path) ? '☑' : '☐'}</span>`}<span class="grow">${esc(f.name)}${f.dir ? '' : `<small>${(f.size / 1048576).toFixed(1)} MB</small>`}</span></button>`).join('') || `<p class="sm">${pickFolder ? 'No folders inside. You can use this one.' : 'Nothing to show here.'}</p>`}
      </div><div class="pickbar">${pickFolder ? '<button class="btn pri" data-act="done">Use this folder</button>'
        : `<button class="btn" data-act="all">Select all</button><button class="btn pri" data-act="done" ${picked.size ? '' : 'disabled'}>Import ${picked.size}</button>`}</div>`;
  }
  on(node, {
    async up() {
      if (path === home) return back();
      path = path.slice(0, path.lastIndexOf('/'));
      draw();
    },
    place(b) { path = home = places[b.dataset.i].path; draw(); },
    type(b) { types.has(b.dataset.t) ? types.delete(b.dataset.t) : types.add(b.dataset.t); picked.clear(); draw(); },
    item(b) {
      const f = items[b.dataset.i];
      if (f.dir) path = f.path;
      else picked.has(f.path) ? picked.delete(f.path) : picked.set(f.path, f);
      const top = node.scrollTop;
      draw();
      node.scrollTop = f.dir ? 0 : top;
    },
    all() { items.filter(f => !f.dir).forEach(f => picked.set(f.path, f)); draw(); },
    async done() { await back(); onPick(pickFolder ? path : [...picked.values()]); },
  });
  draw();
}

// Walks every folder, one at a time, so the screen stays responsive.
export async function scan(onPick) {
  if (!allowed()) return;
  let stopped = false;
  const node = screen(`<div class="head"><button class="ib" data-act="close" aria-label="Back">${icon('back')}</button><h1>Scanning the phone</h1></div>
    <div class="body center"><div class="spinner"></div><p class="found" aria-live="polite"></p><small class="where"></small></div>`, () => { stopped = true; });
  on(node, { close: back });
  const places = roots(), queue = places.filter(p => p.name === 'Internal' || p.name === 'SD card').map(p => p.path);
  const books = [], fonts = [];
  let folders = 0;
  while (queue.length && !stopped && folders++ < 20000) {      // a limit, in case folders loop back
    const folder = queue.shift();
    $('.where', node).textContent = folder;
    for (const f of list(folder)) {
      if (f.name.startsWith('.')) continue;
      if (f.dir) { if (f.name !== 'Android') queue.push(f.path); }
      else if (['epub', 'mobi', 'azw', 'azw3', 'pdf'].includes(ext(f.name))) books.push(f);
      else if (FONTS.includes(ext(f.name))) fonts.push(f);
    }
    $('.found', node).textContent = `${books.length} books and ${fonts.length} fonts found`;
    await new Promise(done => setTimeout(done));
  }
  if (stopped) return;
  const chosen = new Set(books.map((_, i) => i));
  const draw = () => {
    $('.head h1', node).textContent = 'Scan results';
    $('.body', node).innerHTML = `<p>${books.length} books and ${fonts.length} fonts found</p>
      ${books.map((f, i) => `<button class="row" data-act="toggle" data-i="${i}"><span class="check">${chosen.has(i) ? '☑' : '☐'}</span><span class="grow">${esc(f.name)}<small>${esc(f.path.replace('/storage/emulated/0', 'Phone').replace(/\/[^/]*$/, ''))}</small></span></button>`).join('')}
      ${fonts.length ? '<button class="btn" data-act="fonts">Add the fonts</button>' : ''}
      <button class="btn pri" data-act="done" ${chosen.size ? '' : 'disabled'}>Import ${chosen.size} books</button>`;
  };
  on(node, {
    toggle(b) { const i = Number(b.dataset.i); chosen.has(i) ? chosen.delete(i) : chosen.add(i); draw(); },
    async fonts(b) {
      b.disabled = true;
      let added = 0;
      for (const f of fonts) {
        try {
          const font = { name: f.name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N} _-]/gu, '') || 'Font', data: await (await readFile(f)).arrayBuffer() };
          await loadFont(font);
          await db.put('fonts', font);
          added++;
        } catch {}
      }
      toast(`${added} fonts added.`);
    },
    async done() { await back(); onPick(books.filter((_, i) => chosen.has(i))); },
  });
  draw();
}

// Adds files that appeared in a linked folder since the last look.
export async function syncShelf(shelf, importOne) {
  if (!shelf.folder || !hasStorage() || !window.LibooNative.hasFileAccess()) return 0;
  shelf.seen ||= {};
  let added = 0;
  for (const f of list(shelf.folder)) {
    if (f.dir || !BOOKS.includes(ext(f.name)) || shelf.seen[f.path] === f.size) continue;
    let later = false;                                   // true: try this file again next time
    try {
      const file = await readFile(f).catch(error => { later = true; throw error; });
      const { id } = await importOne(file);
      if (!shelf.books.includes(id)) { shelf.books.push(id); added++; }
    } catch (error) {
      later ||= error instanceof DOMException;           // storage trouble, not a bad file
      console.warn(f.name, error.message);
    }
    if (!later) shelf.seen[f.path] = f.size;
    if (!await db.get('shelves', shelf.id)) break;       // the shelf was deleted meanwhile
    await db.put('shelves', shelf);
  }
  return added;
}
