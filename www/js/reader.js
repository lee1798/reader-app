// The reading screen: one chapter in memory at a time, laid out as columns, one column per page.
import * as db from './db.js';
import { $, el, esc, on, screen, sheet, back, toast, settings, saveSettings, uid, today, native, icon, zoom, loadFont } from './util.js';
import { translate } from './translate.js';

const FONTS = { serif: 'Lora, Georgia, serif', sans: 'Inter, Roboto, sans-serif', classic: 'Merriweather, "Times New Roman", serif' };
const HIGHLIGHTS = ['#f9b4cc', '#e2c3f0', '#ffd9a8', '#cbe8d6', '#c2d9f5'];
let r = null;   // state of the open book

export async function openReader(bookId, onExit) {
  const book = await db.get('books', bookId);
  if (!book) return toast('That book is no longer in your library.');
  const root = screen(`
    <div class="view" tabindex="0" aria-label="Book page"><div class="flow"><div class="skeleton">${'<i></i>'.repeat(14)}</div></div></div>
    <div class="measure" aria-hidden="true"></div>
    <div class="status"><span class="chapname"></span><button data-act="chrome" class="counter"></button></div>
    <header class="top"><button class="ib" data-act="exit" aria-label="Back">${icon('back')}</button><h1>${esc(book.title)}</h1><button class="ib" data-act="bookmark" aria-label="Bookmark">${icon('bookmark')}</button></header>
    <footer class="bottom">
      <div class="between"><span class="chapname"></span><span class="percent"></span></div>
      <div class="chapbar" aria-hidden="true"></div>
      <input type="range" min="1" value="1" aria-label="Go to page">
      <div class="between"><button class="ib" data-act="prevch" aria-label="Previous chapter">«</button><b class="counter"></b><button class="ib" data-act="nextch" aria-label="Next chapter">»</button></div>
      <nav><button data-act="contents">${icon('contents')}<span>Contents</span></button><button data-act="search">${icon('search')}<span>Search</span></button><button data-act="notes">${icon('notes')}<span>Notes</span></button><button data-act="settings">Aa<span>Settings</span></button></nav>
    </footer>
    <button class="backjump" data-act="jumpback" hidden></button>
    <div class="selbar" hidden><button data-act="sel-translate">Translate</button><button data-act="sel-copy">Copy</button><button data-act="sel-share">Share</button><button data-act="sel-highlight">Highlight</button></div>`,
    () => { close(); onExit(); });
  root.classList.add('reader');

  r = {
    book, root, view: $('.view', root), flow: $('.flow', root), ch: 0, page: 0, pages: 1, counts: [], history: [], urls: [], token: 0,
    notes: await db.notesOf(bookId),
  };
  book.lastRead = Date.now();
  const listeners = new AbortController();
  r.stop = () => listeners.abort();

  on(root, actions);
  gestures(root);
  let waiting;
  r.view.addEventListener('scroll', () => {          // continuous scrolling: keep the page number and place up to date
    if (!scrolling() || r.busy) return;
    clearTimeout(waiting);
    waiting = setTimeout(() => {
      if (!r) return;
      const bottom = r.view.scrollTop + r.view.clientHeight >= r.view.scrollHeight - 4;
      r.page = bottom ? r.pages - 1 : Math.min(r.pages - 1, Math.floor(r.view.scrollTop / r.step));
      r.off = firstOffset();
      status();
      save();
    }, 120);
  }, { passive: true });
  $('input[type=range]', root).addEventListener('change', e => goPage(Number(e.target.value)));
  document.addEventListener('selectionchange', showSelection, { signal: listeners.signal });
  addEventListener('resize', () => relayout(), { signal: listeners.signal });
  addEventListener('keydown', e => {
    if (e.key === 'ArrowRight') turn(1);
    if (e.key === 'ArrowLeft') turn(-1);
  }, { signal: listeners.signal });

  for (const font of await db.all('fonts')) await loadFont(font).catch(() => {});
  applyLook();
  applyDevice();
  window.libooKey = direction => { if (document.body.lastElementChild === root) turn(direction); };
  chapterBar();
  await document.fonts.ready;
  await show(book.pos.ch, { off: book.pos.off });
  measureAll();
  if (!localStorage.getItem('liboo-hints')) {
    localStorage.setItem('liboo-hints', '1');
    sheet(`<h2>How to read</h2><p><b>Turn pages:</b> swipe, or tap the left or right edge.</p><p><b>Tamil meaning:</b> tap a word.</p><p><b>Menu:</b> tap the top, the bottom or the page number.</p><p><b>Text size:</b> pinch with two fingers.</p><button class="btn pri" data-act="ok">Got it</button>`, { ok: back });
  }
}

function close() {
  save();
  native('setVolumeKeys', false);
  native('setOrientation', 'auto');
  delete window.libooKey;
  r.stop();
  r.urls.forEach(URL.revokeObjectURL);
  r = null;
}

function applyLook() {
  const s = settings, st = r.root.style;
  r.root.dataset.theme = s.theme;
  st.setProperty('--font', FONTS[s.font] || `"${s.font}", Georgia, serif`);
  st.setProperty('--hyphen', s.hyphen);
  r.root.classList.toggle('clean', s.clean === 'on');
  r.root.classList.toggle('scrolling', s.anim === 'scroll');
  st.setProperty('--size', s.size + 'px');
  st.setProperty('--line', s.line);
  st.setProperty('--margin', s.margin + 'px');
  st.setProperty('--align', s.align);
  st.setProperty('--dim', (100 - s.bright) / 140);
}

function applyDevice() {
  native('setVolumeKeys', settings.volume === 'on');
  native('setOrientation', settings.orient);
}

// One coloured block per chapter, sized by its length.
function chapterBar() {
  const starts = [...new Set(r.book.toc.map(t => t.ch))].sort((a, b) => a - b);
  if (starts.length < 2 || starts.length > 120) return;
  if (starts[0]) starts.unshift(0);
  const colors = ['#7a2e8e', '#e8588a', '#a05ab5', '#f09ab8', '#5e2a6e'];
  $('.chapbar', r.root).innerHTML = starts.map((from, i) => {
    const size = r.book.lengths.slice(from, starts[i + 1]).reduce((a, b) => a + b, 0);
    return `<i style="flex:${size} 1 0;background:${colors[i % colors.length]}"></i>`;
  }).join('');
}

// ---- page turn animations: a copy of the old page moves while the new page appears ----
function snapshot() {
  r.root.querySelectorAll('.ghost').forEach(n => n.remove());
  if (settings.anim === 'none' || scrolling() || matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  const ghost = r.view.cloneNode(true);
  ghost.classList.add('ghost');
  ghost.setAttribute('aria-hidden', 'true');
  r.view.before(ghost);
  ghost.querySelector('.flow').scrollTop = 0;
  return ghost;
}
function animate(ghost, direction, from) {
  if (!ghost) return;
  const mode = settings.anim, options = { duration: 260, easing: 'ease-out' };
  const move = v => (mode === 'vertical' ? `translateY(${v}px)` : `translateX(${v}px)`);
  const size = mode === 'vertical' ? innerHeight : innerWidth;
  const coversOld = mode === 'overlay' || (mode === 'withdraw' && direction < 0);
  if (mode === 'withdraw' && direction > 0) r.view.after(ghost);
  const done = () => ghost.remove();
  if (coversOld) return r.view.animate([{ transform: move(direction * size + from) }, { transform: move(0) }], options).finished.then(done, done);
  ghost.animate([{ transform: move(from) }, { transform: move(-direction * size) }], { ...options, fill: 'forwards' }).finished.then(done, done);
  if (mode !== 'withdraw') r.view.animate([{ transform: move(direction * size + from) }, { transform: move(0) }], options);
}

const scrolling = () => settings.anim === 'scroll';
function setColumns(box) {
  if (scrolling()) {
    Object.assign(box.style, { width: r.view.clientWidth + 'px', height: 'auto', columnWidth: 'auto', columnGap: '0' });
    box.querySelectorAll('img').forEach(img => { img.style.maxHeight = r.view.clientHeight - 8 + 'px'; });
    return r.view.clientHeight;
  }
  const width = r.view.clientWidth, gap = settings.margin * 2;
  const two = width > 700 && width > r.view.clientHeight;
  Object.assign(box.style, {
    width: width + 'px', height: r.view.clientHeight + 'px', columnGap: gap + 'px',
    columnWidth: (two ? Math.floor((width - gap) / 2) : width) + 'px',
  });
  box.querySelectorAll('img').forEach(img => { img.style.maxHeight = r.view.clientHeight - 8 + 'px'; });
  return width + gap;
}
const countPages = box => scrolling() ? Math.max(1, Math.ceil((box.scrollHeight - 2) / r.view.clientHeight)) : Math.max(1, Math.ceil((box.scrollWidth + settings.margin * 2 - 1) / (r.view.clientWidth + settings.margin * 2)));

// Loads one chapter and jumps to a character offset, an anchor, or the last page.
async function show(ch, at = {}) {
  const token = ++r.token;
  const data = await db.get('chapters', `${r.book.id}/${ch}`);
  const holder = el('<div></div>');
  holder.innerHTML = data.html;                 // already cleaned at import time
  const urls = [];
  for (const img of holder.querySelectorAll('img')) {
    const blob = await db.get('images', `${r.book.id}/${img.dataset.img}`);
    if (!blob) { img.remove(); continue; }
    urls.push(img.src = URL.createObjectURL(blob));
    await img.decode().catch(() => {});
  }
  if (!r || token !== r.token) return;
  const old = r.urls;
  setTimeout(() => old.forEach(URL.revokeObjectURL), 600);    // the turning page may still show them
  r.urls = urls;
  r.ch = ch;
  r.flow.style.transition = 'none';
  r.flow.style.transform = 'none';
  r.flow.replaceChildren(...holder.childNodes);
  paintHighlights();
  r.step = setColumns(r.flow);
  r.pages = countPages(r.flow);
  r.counts[ch] = r.pages;
  r.text = data.text;

  let page = 0;
  const anchor = at.anchor && r.flow.querySelector(`[data-id="${CSS.escape(at.anchor)}"]`);
  if (at.end) page = r.pages - 1;
  else if (anchor) page = pageOfRect(anchor.getBoundingClientRect());
  else if (at.off) page = pageOfOffset(at.off);
  setPage(page);
  if (scrolling() && at.off) {                    // go to the exact line, not just the screenful that holds it
    const rect = rangeAt(textNodes(), at.off).getClientRects()[0];
    if (rect) {
      r.view.scrollTop = rect.top - r.flow.getBoundingClientRect().top;
      r.page = Math.min(r.pages - 1, Math.floor((r.view.scrollTop + 4) / r.step));
      status();
    }
  }
  if (at.off !== undefined) r.off = at.off;     // keep the exact place through font changes
}

function setPage(page) {
  r.page = Math.max(0, Math.min(page, r.pages - 1));
  if (scrolling()) {
    r.flow.style.transform = 'none';
    r.view.scrollTop = r.page * r.step;
  } else {
    r.flow.style.transform = `translateX(${-r.page * r.step}px)`;
    r.view.scrollTop = 0;
  }
  r.view.style.transform = 'none';
  r.off = firstOffset();
  status();
  save();
}

async function turn(direction, from = 0) {
  if (!r || r.busy) return;
  const next = r.page + direction, ch = r.ch + direction;
  const inChapter = next >= 0 && next < r.pages;
  if (inChapter || (ch >= 0 && ch < r.book.lengths.length)) {
    const ghost = snapshot();
    r.busy = true;
    if (inChapter) setPage(next);
    else await show(ch, direction > 0 ? {} : { end: true });
    if (!r) return;
    r.view.style.transform = 'none';
    r.busy = false;
    return animate(ghost, direction, from);
  }
  setPage(r.page);
  if (direction > 0 && !r.book.finished) {
    r.book.finished = true;
    save();
    sheet(`<h2>You finished it! ★</h2><p>${esc(r.book.title)}</p><button class="btn pri" data-act="ok">Done</button>`, { ok: back });
  }
}

// ---- positions: a place in the book is (chapter, character offset), so it survives font changes ----
function textNodes(box = r.flow) {
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), list = [];
  let start = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    list.push({ node, start });
    start += node.length;
  }
  return list;
}
function rangeAt(nodes, off) {
  let i = nodes.length - 1;
  while (i > 0 && nodes[i].start > off) i--;
  const range = document.createRange(), at = Math.min(off - nodes[i].start, nodes[i].node.length - 1);
  range.setStart(nodes[i].node, Math.max(0, at));
  range.setEnd(nodes[i].node, Math.max(0, at) + 1);
  return range;
}
const pageOfRect = rect => {
  const flow = r.flow.getBoundingClientRect();
  return Math.floor((scrolling() ? rect.top - flow.top + 4 : rect.left - flow.left + 1) / r.step);
};
function pageOfOffset(off) {
  const nodes = textNodes();
  if (!nodes.length) return 0;
  return pageOfRect(rangeAt(nodes, off).getClientRects()[0] || r.flow.getBoundingClientRect());
}
function firstOffset() {
  const nodes = textNodes();
  if (!nodes.length || (!r.page && !scrolling())) return 0;
  let low = 0, high = nodes.at(-1).start + nodes.at(-1).node.length;
  while (low < high) {                                   // binary search for the first letter on this page
    const mid = (low + high) >> 1;
    const rect = rangeAt(nodes, mid).getClientRects()[0];
    const hidden = rect && (scrolling() ? rect.top < r.view.getBoundingClientRect().top - 2 : pageOfRect(rect) < r.page);
    if (hidden) low = mid + 1; else high = mid;
  }
  return low;
}

// ---- page numbers ----
function numbers() {
  const perChar = r.pages / Math.max(1, r.text.length);
  let before = 0, total = 0, estimated = false;
  r.book.lengths.forEach((len, i) => {
    const pages = r.counts[i] ?? (estimated = true, Math.max(1, Math.round(len * perChar)));
    if (i < r.ch) before += pages;
    total += pages;
  });
  return { current: before + r.page + 1, total, estimated };
}
const totalChars = () => r.book.lengths.reduce((a, b) => a + b, 0) || 1;
const charsBefore = () => r.book.lengths.slice(0, r.ch).reduce((a, b) => a + b, 0);

function status() {
  const { current, total, estimated } = numbers();
  const last = r.ch === r.book.lengths.length - 1 && r.page === r.pages - 1;
  r.book.percent = last ? 100 : Math.floor((charsBefore() + r.off) / totalChars() * 100);
  const name = [...r.book.toc].reverse().find(t => t.ch <= r.ch)?.title || r.book.title;
  r.root.querySelectorAll('.counter').forEach(n => { n.textContent = `${current}/${estimated ? '~' : ''}${total}`; });
  r.root.querySelectorAll('.chapname').forEach(n => { n.textContent = name; });
  $('.percent', r.root).textContent = r.book.percent + '%';
  const range = $('input[type=range]', r.root);
  range.max = total;
  range.value = current;
  const marked = r.notes.some(n => n.type === 'bookmark' && n.ch === r.ch && pageOfOffset(n.start) === r.page);
  $('[data-act=bookmark]', r.root).classList.toggle('active', marked);
}

function save() {
  if (!r || r.off === undefined) return;
  r.book.pos = { ch: r.ch, off: r.off };
  db.put('books', r.book);
  native('updateWidget', r.book.title, r.book.percent);
}

// Counts the real pages of every chapter in the background, a little at a time.
async function measureAll() {
  const token = r.layout = uid(), box = $('.measure', r.root), book = r.book;
  for (let i = 0; i < book.lengths.length; i++) {
    await new Promise(done => setTimeout(done, 30));
    if (!r || r.layout !== token) return;
    if (r.counts[i]) continue;
    const data = await db.get('chapters', `${book.id}/${i}`);
    if (!r || r.layout !== token) return;
    box.innerHTML = data.html.replace(/<img[^>]*>/g, '<p class="imgspace"></p>');
    setColumns(box);
    r.counts[i] = countPages(box);
    box.replaceChildren();
    status();
  }
}

async function relayout() {
  if (!r) return;
  const off = r.off;
  applyLook();
  r.view.scrollTop = 0;
  r.counts = [];
  await show(r.ch, { off });
  if (r) measureAll();
}

async function goPage(target) {
  let left = target;
  const perChar = r.pages / Math.max(1, r.text.length);
  for (let i = 0; i < r.book.lengths.length; i++) {
    const pages = r.counts[i] ?? Math.max(1, Math.round(r.book.lengths[i] * perChar));
    if (left <= pages || i === r.book.lengths.length - 1) {
      remember();
      await show(i);
      return setPage(left - 1);
    }
    left -= pages;
  }
}

function remember() {
  r.history.push({ ch: r.ch, off: r.off, page: numbers().current });
  const button = $('.backjump', r.root);
  button.textContent = `↩ Back to page ${r.history.at(-1).page}`;
  button.hidden = false;
}
async function jump(ch, at) { remember(); await show(ch, at); }

// ---- touch: tap edges to turn, tap a word to translate, drag to swipe ----
function gestures(view) {
  let start = null, pinch = null;
  const fingers = new Map();
  const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const lift = e => {
    fingers.delete(e.pointerId);
    if (!pinch || fingers.size) return false;
    const size = pinch.size;
    pinch = null;
    if (size !== settings.size) { settings.size = size; saveSettings(); relayout(); }
    return true;
  };
  view.addEventListener('pointerdown', e => {
    if (e.target.closest('button, .top, .bottom, .selbar')) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) {                                     // two fingers: change the text size
      pinch = { from: spread() || 1, size: settings.size };
      start = null;
      r.view.style.transform = 'none';
      return;
    }
    start = { x: e.clientX, y: e.clientY, time: Date.now() };
  });
  view.addEventListener('pointermove', e => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) {
      if (fingers.size === 2) {
        pinch.size = Math.max(12, Math.min(34, Math.round(settings.size * spread() / pinch.from)));
        toast(`Text size ${pinch.size}`);
      }
      return;
    }
    if (!start || !window.getSelection().isCollapsed) return;
    const dx = e.clientX - start.x;
    if (!start.drag && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(e.clientY - start.y)) {
      start.drag = true;
      view.setPointerCapture(e.pointerId);
    }
    if (start.drag && !['none', 'vertical', 'scroll'].includes(settings.anim)) r.view.style.transform = `translateX(${dx}px)`;
  });
  view.addEventListener('pointercancel', e => { lift(e); if (start?.drag) setPage(r.page); start = null; });
  view.addEventListener('pointerup', e => {
    if (lift(e) || !start) return;
    const { x, time, drag } = start;
    const dx = e.clientX - x;
    start = null;
    if (drag) {
      if (Math.abs(dx) > view.clientWidth * .1) turn(dx < 0 ? 1 : -1, settings.anim === 'vertical' ? 0 : dx); else setPage(r.page);
    } else if (Date.now() - time < 350 && window.getSelection().isCollapsed) tap(e);
  });
  view.addEventListener('click', e => e.preventDefault());        // links are handled by tap()
}

function tap(e) {
  if (r.root.classList.contains('chrome')) return r.root.classList.remove('chrome');
  const link = e.target.closest('a');
  if (link?.dataset.file) return follow(link);
  const img = e.target.closest('img');
  if (img) return zoom(img.src, 'Book image');
  const x = e.clientX / innerWidth, y = e.clientY / innerHeight;
  const side = settings.zones === 'left' ? -1 : 1;
  if (x < .2) return turn(-side);
  if (x > .8) return turn(side);
  const word = y > .1 && y < .9 && wordAt(e.clientX, e.clientY);
  if (word) return translate(word.text, r.book, () => highlight(word.start, word.end));
  r.root.classList.add('chrome');
}

function wordAt(x, y) {
  const range = document.caretRangeFromPoint?.(x, y);
  const node = range?.startContainer;
  if (!node || node.nodeType !== 3) return null;
  const segments = new Intl.Segmenter(undefined, { granularity: 'word' }).segment(node.data);
  const hit = segments.containing(range.startOffset);
  if (!hit?.isWordLike) return null;
  const box = document.createRange();
  box.setStart(node, hit.index);
  box.setEnd(node, hit.index + hit.segment.length);
  const rect = box.getBoundingClientRect();
  if (x < rect.left - 6 || x > rect.right + 6 || y < rect.top - 6 || y > rect.bottom + 6) return null;
  const start = textNodes().find(n => n.node === node).start + hit.index;
  return { text: hit.segment, start, end: start + hit.segment.length };
}

async function follow(link) {
  const { file, anchor } = link.dataset;
  const ch = r.book.anchors[`${file}#${anchor}`] ?? r.book.files[file];
  if (ch === undefined) return;
  if (anchor && link.textContent.trim().length <= 4) {            // short link text such as [1] is a footnote
    const data = await db.get('chapters', `${r.book.id}/${ch}`);
    const holder = el(`<div>${data.html.replace(/<img[^>]*>/g, '')}</div>`);
    let note = holder.querySelector(`[data-id="${CSS.escape(anchor)}"]`);
    if (note && !note.textContent.replace(/[\d\[\]\s.*]/g, '')) note = note.parentElement;
    if (note && note.textContent.length < 800) return sheet(`<h2>Footnote</h2><p>${esc(note.textContent)}</p>`);
  }
  jump(ch, { anchor });
}

// ---- selection, highlights, bookmarks ----
function selection() {
  const sel = window.getSelection();
  if (!r || sel.isCollapsed || !r.flow.contains(sel.anchorNode) || !r.flow.contains(sel.focusNode)) return null;
  const range = sel.getRangeAt(0), head = document.createRange();
  head.setStart(r.flow, 0);
  head.setEnd(range.startContainer, range.startOffset);
  const start = head.toString().length, text = range.toString();
  return text.trim() ? { text: text.trim(), start, end: start + text.length } : null;
}
function showSelection() {
  if (!r) return;
  const found = selection();
  if (found) r.selected = found;
  $('.selbar', r.root).hidden = !found;
}

function paintHighlights() {
  for (const note of r.notes.filter(n => n.type === 'highlight' && n.ch === r.ch)) {
    for (const { node, start } of textNodes()) {
      const from = Math.max(note.start - start, 0), to = Math.min(note.end - start, node.length);
      if (from >= to) continue;
      const range = document.createRange(), mark = document.createElement('mark');
      range.setStart(node, from);
      range.setEnd(node, to);
      mark.style.background = note.color;
      range.surroundContents(mark);
    }
  }
}

function highlight(start, end) {
  const note = { id: uid(), bookId: r.book.id, type: 'highlight', ch: r.ch, start, end, text: r.text.slice(start, end), color: HIGHLIGHTS[0], note: '', date: today() };
  const node = sheet(`<h2>Highlight</h2><p class="quote">${esc(note.text)}</p>
    <div class="swatches">${HIGHLIGHTS.map((c, i) => `<button data-act="color" data-c="${c}" style="background:${c}" class="${i ? '' : 'active'}" aria-label="Colour ${i + 1}"></button>`).join('')}</div>
    <label>Note<textarea rows="3" placeholder="Write a note…"></textarea></label>
    <button class="btn pri" data-act="save">Save</button>`, {
    color(button) {
      note.color = button.dataset.c;
      node.querySelectorAll('.swatches button').forEach(b => b.classList.toggle('active', b === button));
    },
    async save() {
      note.note = $('textarea', node).value.trim();
      await db.put('notes', note);
      r.notes.push(note);
      window.getSelection().removeAllRanges();
      back();
      show(r.ch, { off: r.off });
    },
  });
}

// ---- panels ----
function panel(title, body) {
  const node = screen(`<div class="head"><button class="ib" data-close aria-label="Back">${icon('back')}</button><h1>${title}</h1></div><div class="body">${body}</div>`);
  $('[data-close]', node).onclick = back;
  return node;
}

function contents() {
  const toc = r.book.toc.length ? r.book.toc : r.book.lengths.map((_, i) => ({ title: `Part ${i + 1}`, ch: i }));
  const current = toc.findLastIndex(t => t.ch <= r.ch);
  const node = panel('Contents', toc.map((t, i) => `<button class="row ${i === current ? 'active' : ''}" data-act="go" data-i="${i}">${esc(t.title)}<small>${Math.floor(r.book.lengths.slice(0, t.ch).reduce((a, b) => a + b, 0) / totalChars() * 100)}%</small></button>`).join(''));
  on(node, { async go(b) { const t = toc[b.dataset.i]; await back(); jump(t.ch, { anchor: t.anchor }); } });
}

function remembered(add) {
  let list = [];
  try { list = JSON.parse(localStorage.getItem('liboo-searches') || '[]'); } catch {}
  if (add) localStorage.setItem('liboo-searches', JSON.stringify(list = [add, ...list.filter(q => q !== add)].slice(0, 6)));
  return list;
}

function search() {
  const node = panel('Search', `<form><input class="field" type="search" placeholder="Word, phrase or page number" aria-label="Search in book"></form><div class="history"></div><div class="results"></div>`);
  const results = $('.results', node);
  let hits = [];
  $('form', node).onsubmit = async e => {
    e.preventDefault();
    const query = $('input', node).value.trim();
    if (!query) return;
    remembered(query);
    drawHistory();
    hits = [];
    results.textContent = 'Searching…';
    for (let ch = 0; ch < r.book.lengths.length && hits.length < 100; ch++) {
      const { text } = await db.get('chapters', `${r.book.id}/${ch}`);
      const low = text.toLowerCase(), q = query.toLowerCase();
      for (let at = low.indexOf(q); at >= 0 && hits.length < 100; at = low.indexOf(q, at + q.length)) {
        hits.push({ ch, off: at, html: `${esc(text.slice(Math.max(0, at - 40), at))}<b>${esc(text.slice(at, at + q.length))}</b>${esc(text.slice(at + q.length, at + q.length + 60))}` });
      }
    }
    const page = /^\d+$/.test(query) ? Number(query) : 0;
    results.innerHTML = (page > 0 && page <= numbers().total ? `<button class="row" data-act="page" data-p="${page}">Go to page ${page}</button>` : '')
      + `<p class="sm">${hits.length}${hits.length === 100 ? '+' : ''} results</p>`
      + hits.map((h, i) => `<button class="row text" data-act="hit" data-i="${i}">…${h.html}…</button>`).join('');
  };
  const drawHistory = () => {
    $('.history', node).innerHTML = `<div class="chips">${remembered().map(q => `<button class="chip" data-act="again" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>`;
  };
  drawHistory();
  on(node, {
    again(b) { $('input', node).value = b.dataset.q; $('form', node).requestSubmit(); },
    async hit(b) { const h = hits[b.dataset.i]; await back(); jump(h.ch, { off: h.off }); },
    async page(b) { await back(); goPage(Number(b.dataset.p)); },
  });
}

function notes(tab = 'bookmark') {
  const node = panel('Bookmarks and notes', `<div class="tabs"><button data-act="tab" data-t="bookmark">Bookmarks</button><button data-act="tab" data-t="highlight">Highlights</button></div><div class="list"></div>`);
  const draw = () => {
    node.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.t === tab));
    const items = r.notes.filter(n => n.type === tab).sort((a, b) => a.ch - b.ch || a.start - b.start);
    $('.list', node).innerHTML = (tab === 'highlight' && items.length ? '<button class="btn pri" data-act="export">Export all quotes</button>' : '')
      + (items.map(n => `<div class="card"><button class="row text" data-act="go" data-id="${n.id}">${n.name ? `<b>${esc(n.name)}</b><br>` : ''}<span style="${n.color ? `background:${n.color};color:#2a1630` : ''}">${esc(n.text)}</span>${n.note ? `<br><small>Note: ${esc(n.note)}</small>` : ''}<br><small>${n.date}</small></button>
        <div class="between">${tab === 'bookmark' ? `<button class="link" data-act="rename" data-id="${n.id}">Rename</button>` : '<span></span>'}<button class="link red" data-act="remove" data-id="${n.id}">Delete</button></div></div>`).join('')
        || '<p class="sm">Nothing saved yet.</p>');
  };
  const find = b => r.notes.find(n => n.id === b.dataset.id);
  on(node, {
    tab(b) { tab = b.dataset.t; draw(); },
    async go(b) { const n = find(b); await back(); jump(n.ch, { off: n.start }); },
    async remove(b) { const n = find(b); await db.del('notes', n.id); r.notes.splice(r.notes.indexOf(n), 1); draw(); show(r.ch, { off: r.off }); },
    rename(b) {
      const n = find(b);
      const s = sheet(`<h2>Rename bookmark</h2><input class="field" aria-label="Name" value="${esc(n.name || '')}"><button class="btn pri" data-act="save">Save</button>`, {
        async save() { n.name = $('input', s).value.trim(); await db.put('notes', n); back(); draw(); },
      });
    },
    export() { share(r.notes.filter(n => n.type === 'highlight').map(n => `“${n.text}”${n.note ? `\nNote: ${n.note}` : ''}`).join('\n\n') + `\n\n— ${r.book.title}`); },
  });
  draw();
}

async function share(text) {
  try {
    if (navigator.share) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast('Copied, ready to paste.'); }
  } catch (error) {
    if (error.name !== 'AbortError') toast('Sharing did not work on this phone.');
  }
}

export async function readingSettings(changed) {
  const fonts = await db.all('fonts');
  const chips = (key, options) => `<div class="chips">${options.map(([v, label]) => `<button class="chip ${String(settings[key]) === String(v) ? 'active' : ''}" data-act="set" data-k="${key}" data-v="${v}">${label}</button>`).join('')}</div>`;
  const slider = (key, label, min, max, step) => `<div class="slider"><span>${label}</span><button class="ib" data-act="step" data-k="${key}" data-d="-1" aria-label="Less ${label}">−</button><input type="range" aria-label="${label}" data-k="${key}" min="${min}" max="${max}" step="${step}" value="${settings[key]}"><button class="ib" data-act="step" data-k="${key}" data-d="1" aria-label="More ${label}">+</button></div>`;
  const node = sheet(`<h2>Reading settings</h2>
    <div class="swatches">${['white', 'rose', 'sepia', 'dark', 'black'].map(t => `<button data-act="set" data-k="theme" data-v="${t}" data-theme="${t}" class="${settings.theme === t ? 'active' : ''}" aria-label="${t} theme"></button>`).join('')}</div>
    ${chips('font', [['serif', 'Lora'], ['classic', 'Merriweather'], ['sans', 'Inter'], ...fonts.map(f => [esc(f.name), esc(f.name)])])}
    <label class="btn filebtn">Add your own font<input type="file" accept=".ttf,.otf,.woff,.woff2" hidden></label>
    ${slider('size', 'Size', 12, 34, 1)}${slider('line', 'Line spacing', 1.2, 2.2, .1)}${slider('margin', 'Margins', 8, 48, 2)}${slider('bright', 'Brightness', 30, 100, 5)}
    ${chips('align', [['left', 'Left'], ['justify', 'Justify']])}
    <b>Page turn</b>${chips('anim', [['slide', 'Shift'], ['overlay', 'Overlay'], ['withdraw', 'Withdraw'], ['vertical', 'Vertical'], ['scroll', 'Scrolling'], ['none', 'None']])}
    <button class="btn" data-act="zones">Show tap zones</button>
    <b>Edge taps</b>${chips('zones', [['normal', 'Right is next'], ['left', 'Left is next']])}
    <b>Volume buttons turn pages</b>${chips('volume', [['on', 'On'], ['off', 'Off']])}
    <b>Orientation</b>${chips('orient', [['auto', 'Auto'], ['portrait', 'Portrait'], ['landscape', 'Landscape']])}
    <b>Word breaking (hyphens)</b>${chips('hyphen', [['auto', 'On'], ['manual', 'Off']])}
    <b>Text and nothing more</b>${chips('clean', [['off', 'Off'], ['on', 'On']])}`, {
    step(b) {
      const input = node.querySelector(`input[data-k="${b.dataset.k}"]`);
      b.dataset.d > 0 ? input.stepUp() : input.stepDown();
      input.dispatchEvent(new Event('change'));
    },
    zones() {
      const left = settings.zones === 'left';
      const guide = el(`<div class="zones" aria-hidden="true"><div>${left ? 'Next' : 'Previous'}</div><div>Word or menu</div><div>${left ? 'Previous' : 'Next'}</div></div>`);
      document.body.append(guide);
      setTimeout(() => guide.remove(), 2500);
    },
    set(b) {
      const k = b.dataset.k;
      settings[k] = b.dataset.v;
      saveSettings();
      node.querySelectorAll(`[data-k="${k}"]`).forEach(x => x.classList.toggle('active', x === b));
      changed();
    },
  });
  node.classList.add('clear');
  $('input[type=file]', node).addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    const name = file.name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N} _-]/gu, '') || 'My font';
    try {
      const font = { name, data: await file.arrayBuffer() };
      await loadFont(font);
      await db.put('fonts', font);
      settings.font = name;
      saveSettings();
      changed();
      back();
      toast(`${name} added.`);
    } catch {
      toast('That font file could not be read.');
    }
  });
  node.querySelectorAll('input[type=range]').forEach(input => input.addEventListener('change', () => {
    settings[input.dataset.k] = Number(input.value);
    saveSettings();
    changed();
  }));
}

const actions = {
  exit: back,
  chrome: () => r.root.classList.toggle('chrome'),
  contents, search, notes: () => notes(),
  settings: () => readingSettings(() => { applyDevice(); relayout(); }),
  async bookmark() {
    const existing = r.notes.find(n => n.type === 'bookmark' && n.ch === r.ch && pageOfOffset(n.start) === r.page);
    if (existing) {
      await db.del('notes', existing.id);
      r.notes.splice(r.notes.indexOf(existing), 1);
    } else {
      const note = { id: uid(), bookId: r.book.id, type: 'bookmark', ch: r.ch, start: r.off, text: r.text.slice(r.off, r.off + 120).trim() || 'Picture', date: today() };
      await db.put('notes', note);
      r.notes.push(note);
    }
    status();
  },
  prevch: () => r.ch > 0 && jump(r.ch - 1),
  nextch: () => r.ch < r.book.lengths.length - 1 && jump(r.ch + 1),
  async jumpback() {
    const place = r.history.pop();
    const button = $('.backjump', r.root);
    button.hidden = !r.history.length;
    if (r.history.length) button.textContent = `↩ Back to page ${r.history.at(-1).page}`;
    await show(place.ch, { off: place.off });
  },
  'sel-copy': () => navigator.clipboard.writeText(r.selected.text).then(() => toast('Copied.'), () => toast('Could not copy.')),
  'sel-share': () => share(r.selected.text),
  'sel-highlight': () => highlight(r.selected.start, r.selected.end),
  'sel-translate': () => { const s = r.selected; translate(s.text, r.book, () => highlight(s.start, s.end)); },
};
