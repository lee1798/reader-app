// The reading screen: one chapter in memory at a time, laid out as columns, one column per page.
import * as db from './db.js';
import { pictureReader } from './books.js';
import { $, el, esc, on, screen, sheet, back, toast, settings, saveSettings, uid, today, native, icon, zoom, loadFont, report, friendly, note, onTop } from './util.js';
import { translate } from './translate.js';
import { SHY, plain, inDom, hyphenate } from './hyphens.js';

const FONTS = { classic: 'Merriweather, "Times New Roman", serif', droid: '"Droid Serif", serif', opensans: '"Open Sans", sans-serif', noto: '"Noto Sans Tamil"', hind: '"Hind Madurai"' };
const FONT_NAMES = { classic: 'Merriweather', droid: 'Droid Serif', opensans: 'Open Sans', noto: 'Noto Sans Tamil', hind: 'Hind Madurai' };
const FONT_GROUPS = [['English', ['classic', 'droid', 'opensans']], ['Tamil', ['noto', 'hind']]];
const family = id => FONTS[id] || `"${id}", Georgia, serif`;
// Pages must be measured with the real font, so wait for it first.
const fontsReady = () => Promise.all([400, 700].map(w => document.fonts.load(`${w} ${settings.size}px ${family(settings.font)}, "Noto Sans Tamil"`, 'a அ'))).catch(() => {});
const HIGHLIGHTS = ['#f9b4cc', '#e2c3f0', '#ffd9a8', '#cbe8d6', '#c2d9f5'];
let r = null;   // state of the open book

export async function openReader(bookId, onExit) {
  const book = await db.get('books', bookId);
  if (!book) return toast('That book is no longer in your library.');
  const saved = await db.notesOf(bookId);
  const root = screen(`
    <div class="view" tabindex="0" aria-label="Book page"><div class="flow"><div class="skeleton">${'<i></i>'.repeat(30)}</div></div></div>
    <div class="measure" aria-hidden="true"></div>
    <div class="loading" role="status" hidden><div class="spinner"></div><span>Loading page…</span></div>
    <div class="status"><span class="chapname"></span><button data-act="chrome" class="counter"></button></div>
    <header class="top"><button class="ib" data-act="exit" aria-label="Back">${icon('back')}</button><h1>${esc(book.title)}</h1><button class="ib" data-act="bookmark" aria-label="Bookmark">${icon('bookmark')}</button></header>
    <footer class="bottom">
      <div class="between"><span class="chapname"></span><span class="percent"></span></div>
      <input type="range" min="1" value="1" aria-label="Go to page">
      <div class="between"><button class="ib" data-act="prevch" aria-label="Previous chapter">«</button><b class="counter"></b><button class="ib" data-act="nextch" aria-label="Next chapter">»</button></div>
      <button class="backjump" data-act="jumpback" hidden></button>
      <nav><button data-act="contents">${icon('contents')}<span>Contents</span></button><button data-act="search">${icon('search')}<span>Search</span></button><button data-act="notes">${icon('notes')}<span>Notes</span></button><button data-act="settings">Aa<span>Settings</span></button></nav>
    </footer>
    <div class="selbar" hidden>${[['translate', 'Translate', 'translate'], ['copy', 'Copy', 'copy'], ['share', 'Share', 'share'], ['highlight', 'Highlight', 'pen'], ['note', 'Note', 'note']]
      .map(([act, label, pic]) => `<button data-act="sel-${act}">${icon(pic)}<span>${label}</span></button>`).join('')}</div>
    <div class="findbar" hidden><button data-act="findprev" aria-label="Previous match">‹</button><button class="grow" data-act="findlist" aria-label="All results"><b></b><small></small></button><button data-act="findnext" aria-label="Next match">›</button><button data-act="findclose" aria-label="Close search">${icon('close')}</button></div>`,
    () => { close(); onExit(); });
  root.classList.add('reader');

  // Set up without waiting for anything, so that leaving at any moment is safe.
  const me = r = {
    book, root, pictures: pictureReader(bookId), view: $('.view', root), flow: $('.flow', root), ch: 0, page: 0, pages: 1, est: null, from: null, landed: null, urls: [], token: 0, cache: new Map(), touched: 0,
    notes: saved,
  };
  applyLook();                       // the chosen theme, before anything has loaded
  book.lastRead = Date.now();
  const listeners = new AbortController();
  r.stop = () => listeners.abort();

  on(root, actions);
  gestures(root);
  let waiting;
  r.view.addEventListener('scroll', () => {          // continuous scrolling: keep the page number and place up to date
    if (!r || r.busy) return;
    if (!scrolling()) {
      // Selecting text can make the phone scroll the pages by itself: put the page back.
      if (!r.gliding && !r.dragging && Math.abs(r.view.scrollLeft - r.page * r.step) > 1) r.view.scrollLeft = r.page * r.step;
      return;
    }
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
  document.addEventListener('copy', e => {           // copied words must not carry the soft hyphens
    const text = String(window.getSelection());
    if (!text.includes(SHY)) return;
    e.clipboardData.setData('text/plain', plain(text));
    e.preventDefault();
  }, { signal: listeners.signal });
  addEventListener('resize', () => {
    clearTimeout(me.resizing);
    me.resizing = setTimeout(() => {
      // Nothing to do if the page is the same size, hidden, or only squeezed by the keyboard.
      if (r !== me || !me.view.clientWidth || me.size === `${me.view.clientWidth}x${me.view.clientHeight}`) return;
      if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
      relayout();
    }, 200);
  }, { signal: listeners.signal });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || !r) return;
    flush();
    native('updateWidget', r.book.title, r.book.percent);
  }, { signal: listeners.signal });
  addEventListener('keydown', e => {
    if (e.key === 'ArrowRight') turn(1);
    if (e.key === 'ArrowLeft') turn(-1);
  }, { signal: listeners.signal });

  for (const font of await db.all('fonts')) await loadFont(font).catch(() => {});
  if (r !== me) return;
  applyLook();
  applyDevice();
  window.libooKey = direction => { if (onTop(root)) turn(direction); };
  try {
    await fontsReady();
    await document.fonts.ready;
    if (r !== me) return;
    await estimate();
    if (r !== me) return;
    await show(Math.min(book.pos.ch, book.lengths.length - 1), { off: book.pos.off });
  } catch (error) {
    if (r !== me) return;
    report(error.friendly ? error : friendly('This book could not be opened.'));
    return back();
  }
  if (r !== me) return;
  localStorage.setItem('liboo-open', bookId);        // so it comes back if Android restarts the app
  if (!localStorage.getItem('liboo-hints')) {
    localStorage.setItem('liboo-hints', '1');
    sheet(`<h2>How to read</h2><p><b>Turn pages:</b> swipe, or tap the left or right edge.</p><p><b>Tamil meaning:</b> press and hold a word, then tap Translate.</p><p><b>Menu:</b> tap the top, the bottom or the page number.</p><p><b>Text size:</b> pinch with two fingers.</p><button class="btn pri" data-act="ok">Got it</button>`, { ok: back });
  }
}

function close() {
  if (!r) return;
  localStorage.removeItem('liboo-open');
  flush();
  save();
  native('updateWidget', r.book.title, r.book.percent);
  native('setBrightness', -1);
  clearTimeout(r.preparing);
  native('setVolumeKeys', false);
  native('setOrientation', 'auto');
  delete window.libooKey;
  r.stop();
  clearFound();
  r.urls.forEach(URL.revokeObjectURL);
  r = null;
}

function applyLook() {
  const s = settings, st = r.root.style;
  r.root.dataset.theme = s.theme;
  document.body.dataset.theme = s.theme;              // sheets and menus follow the page
  st.setProperty('--font', family(s.font));
  st.setProperty('--hyphen', s.hyphen);
  r.root.classList.toggle('clean', s.clean === 'on');
  r.root.classList.toggle('bookstyle', s.bookstyle === 'on');
  r.root.classList.toggle('scrolling', s.anim === 'scroll');
  st.setProperty('--size', s.size + 'px');
  st.setProperty('--spacing', s.line);
  st.setProperty('--margin', s.margin + 'px');
  st.setProperty('--align', s.align);
  const auto = s.autobright === 'on';
  if (window.LibooNative?.setBrightness) {                       // the phone's real brightness
    native('setBrightness', auto ? -1 : s.bright / 100);
    st.setProperty('--dim', 0);
  } else st.setProperty('--dim', auto ? 0 : (100 - s.bright) / 140);
}

function applyDevice() {
  native('setVolumeKeys', settings.volume === 'on');
  native('setOrientation', settings.orient);
}

// ---- page turn animations ----
// "Shift" just slides the columns that are already on screen, so it starts at once.
// The other styles, and moving to a new chapter, use a hidden copy of the page that is prepared in advance.
const moves = () => !['none', 'scroll'].includes(settings.anim) && !matchMedia('(prefers-reduced-motion: reduce)').matches;

function prepare() {
  if (!r) return;
  r.spare?.remove();
  r.spare = null;
  if (!moves()) return;
  const spare = r.view.cloneNode(true);
  spare.classList.add('ghost');
  spare.setAttribute('aria-hidden', 'true');
  spare.style.cssText = 'visibility:hidden';
  r.view.before(spare);
  r.spare = spare;
  r.stale = false;
}
// Shows the copy exactly where the page is now.
function cover() {
  if (!moves()) return null;
  if (!r.spare || r.stale) prepare();
  const ghost = r.spare;
  ghost.getAnimations().forEach(a => a.cancel());
  ghost.style.visibility = 'visible';
  ghost.style.zIndex = '';
  ghost.scrollLeft = r.page * r.step;
  return ghost;
}
function animate(ghost, direction, from) {
  if (!ghost) return;
  const mode = settings.anim, options = { duration: 220, easing: 'cubic-bezier(.2,.7,.3,1)' };
  const move = v => (mode === 'vertical' ? `translateY(${v}px)` : `translateX(${v}px)`);
  const size = mode === 'vertical' ? innerHeight : innerWidth;
  const coversOld = mode === 'overlay' || (mode === 'withdraw' && direction < 0);
  r.view.getAnimations().forEach(a => a.cancel());
  if (mode === 'withdraw' && direction > 0) ghost.style.zIndex = '1';      // the old page leaves on top
  const done = () => { ghost.style.visibility = 'hidden'; };
  if (coversOld) return r.view.animate([{ transform: move(direction * size + from) }, { transform: move(0) }], options).finished.then(done, done);
  ghost.animate([{ transform: move(from) }, { transform: move(-direction * size) }], options).finished.then(done, () => {});
  if (mode !== 'withdraw') r.view.animate([{ transform: move(direction * size + from) }, { transform: move(0) }], options);
}

const scrolling = () => settings.anim === 'scroll';
const flicking = () => performance.now() - (r?.turned || -1e9) < 500;
// The width of the text on one screen; the view itself also holds a margin on each side.
const textWidth = () => r.view.clientWidth - (scrolling() ? 0 : settings.margin * 2);

// Pages are moved by scrolling. The phone then only draws what is on screen, instead of
// redrawing the whole chapter for every step of a swipe.
function halt() {
  if (r?.gliding) cancelAnimationFrame(r.gliding);
  if (r) r.gliding = 0;
}
function glide(to, ms) {
  halt();
  const me = r, from = me.view.scrollLeft, began = performance.now();
  const step = () => {
    const done = Math.min(1, (performance.now() - began) / ms);
    me.view.scrollLeft = from + (to - from) * (1 - (1 - done) ** 3);
    me.gliding = done < 1 && r === me ? requestAnimationFrame(step) : 0;
  };
  me.gliding = requestAnimationFrame(step);
}
// A marker after the last page, so that the last page can be scrolled fully into view.
function markEnd() {
  r.view.querySelector('.end')?.remove();
  if (scrolling()) return;
  const end = el('<i class="end" aria-hidden="true"></i>');
  end.style.left = r.pages * r.step - 1 + 'px';
  r.view.append(end);
}
// The hidden copy is only needed for some page styles, and where a chapter ends.
// Making it when it is not needed would double the work for every new chapter.
function getReady() {
  clearTimeout(r.preparing);
  if (settings.anim !== 'slide' || !r.page || r.page >= r.pages - 1) r.preparing = setTimeout(() => { if (r && (!r.spare || r.stale)) prepare(); }, 320);
}
function setColumns(box) {
  if (scrolling()) {
    Object.assign(box.style, { width: textWidth() + 'px', height: 'auto', columnWidth: 'auto', columnGap: '0' });
    box.querySelectorAll('img').forEach(img => { img.style.maxHeight = r.view.clientHeight - 8 + 'px'; });
    return r.view.clientHeight;
  }
  const width = textWidth(), gap = settings.margin * 2;
  const two = width > 700 && width > r.view.clientHeight;
  Object.assign(box.style, {
    width: width + 'px', height: r.view.clientHeight + 'px', columnGap: gap + 'px',
    columnWidth: (two ? Math.floor((width - gap) / 2) : width) + 'px',
  });
  box.querySelectorAll('img').forEach(img => { img.style.maxHeight = r.view.clientHeight - 8 + 'px'; });
  return width + gap;
}
const countPages = box => scrolling() ? Math.max(1, Math.ceil((box.scrollHeight - 2) / r.view.clientHeight)) : Math.max(1, Math.ceil((box.scrollWidth + settings.margin * 2 - 1) / r.view.clientWidth));

// Loads one chapter and jumps to a character offset, an anchor, or the last page.
// The chapters before and after are read ahead, so crossing a chapter does not stall.
function chapter(ch) {
  const me = r;
  if (!me.cache.has(ch)) me.cache.set(ch, part(me, ch, () => r === me && Math.abs(ch - me.wanted) <= 1).catch(error => {
    me.cache.delete(ch);
    throw error;
  }));
  return me.cache.get(ch);
}
async function part(me, ch, wanted) {
  const { data, attempt, reason } = await db.readPart(`${me.book.id}/${ch}`, wanted);
  if (attempt) note(`Part ${ch + 1} of ${me.book.lengths.length}: ${data ? 'loaded after' : 'gave up after'} ${attempt} more tries (${reason})`);
  if (data) return data;
  throw friendly('This page did not load. Wait a moment and try again.');
}

async function show(ch, at = {}) {
  const me = r;
  if (!me) return;
  const token = ++me.token;
  me.wanted = ch;
  const spinner = $('.loading', me.root);
  const slow = setTimeout(() => { spinner.hidden = false; }, 400);
  let data;
  try {
    data = await chapter(ch);
  } catch (error) {
    if (r !== me || token !== me.token) return;       // the reader has already gone elsewhere
    throw error;
  } finally {
    clearTimeout(slow);
    if (token === me.token) spinner.hidden = true;
  }
  if (r !== me || token !== me.token) return;
  const holder = el('<div></div>');
  holder.innerHTML = data.html;                 // already cleaned at import time
  const urls = [];
  const { pictures } = r;
  await Promise.all([...holder.querySelectorAll('img')].map(async img => {
    const blob = await pictures(img.dataset.img).catch(() => null);
    if (!blob) return img.remove();
    urls.push(img.src = URL.createObjectURL(blob));
    await img.decode().catch(() => {});
  }));
  if (r !== me || token !== me.token) return urls.forEach(URL.revokeObjectURL);
  const old = r.urls;
  setTimeout(() => old.forEach(URL.revokeObjectURL), 600);    // the turning page may still show them
  r.urls = urls;
  const came = r.ch;
  r.ch = ch;
  halt();
  r.view.scrollLeft = 0;
  r.flow.replaceChildren(...holder.childNodes);
  if (settings.bookstyle === 'on') hyphenate(r.flow);
  paintHighlights();
  paintFound();
  r.step = setColumns(r.flow);
  r.pages = countPages(r.flow);
  fitTotal(ch, came);
  r.text = plain(data.text);
  r.stale = true;
  r.spare?.remove();
  r.spare = null;
  markEnd();
  for (const key of r.cache.keys()) if (Math.abs(key - ch) > 1) r.cache.delete(key);
  for (const n of [ch + 1, ch - 1]) if (n >= 0 && n < r.book.lengths.length) chapter(n).then(near => {
    for (const [, path] of near.html.matchAll(/data-img="([^"]+)"/g)) if (r === me) pictures(path.replace(/&amp;/g, '&')).catch(() => {});
  }).catch(() => {});
  r.size = `${r.view.clientWidth}x${r.view.clientHeight}`;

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
  getReady();
  if (at.off !== undefined) r.off = at.off;     // keep the exact place through font changes
  return true;                                   // false means the reader went somewhere else meanwhile
}

// The page moves first. Saving and counting wait until the movement has finished.
function setPage(page, slide = 0, wait = slide) {
  r.page = Math.max(0, Math.min(page, r.pages - 1));
  halt();
  if (scrolling()) r.view.scrollTop = r.page * r.step;
  else {
    if (slide) glide(r.page * r.step, slide);
    else r.view.scrollLeft = r.page * r.step;
    r.view.scrollTop = 0;
  }
  r.view.style.transform = 'none';
  clearTimeout(r.pending);
  if (!wait) return settle();
  r.pending = setTimeout(settle, wait + 40);
  const { current, total } = numbers();          // the page number follows at once
  r.root.querySelectorAll('.counter').forEach(n => { n.textContent = `${current}/${total}`; });
}
function settle() {
  if (!r) return;
  r.pending = null;
  r.off = firstOffset();
  status();
  save();
  getReady();
}
const flush = () => { if (r?.pending) { clearTimeout(r.pending); settle(); } };

async function turn(direction, from = 0) {
  if (!r) return;
  if (r.busy) {
    const spinner = $('.loading', r.root);
    if (spinner.hidden || performance.now() - r.waitingSince < 1500) { r.queued = direction; return; }   // do it next
    r.token++;                                   // it has been loading a long time: stop waiting for it
    r.busy = false;
    spinner.hidden = true;
    if (r.spare) r.spare.style.visibility = 'hidden';
  }
  r.queued = 0;                                  // an older waiting swipe no longer applies
  const hurry = flicking();                      // flipping quickly to find a place: no animation
  r.turned = performance.now();
  r.touched = Date.now();
  const next = r.page + direction, ch = r.ch + direction;
  const inChapter = next >= 0 && next < r.pages;
  if (inChapter && hurry) return setPage(next, 0, 250);   // place is saved once the flicking stops
  if (inChapter && ['slide', 'none', 'scroll'].includes(settings.anim)) {
    const left = 1 - Math.min(1, Math.abs(from) / innerWidth);      // less distance left, less time
    return setPage(next, settings.anim === 'slide' && moves() ? Math.round(70 + 110 * left) : 0);
  }
  if (inChapter || (ch >= 0 && ch < r.book.lengths.length)) {
    flush();
    const ghost = hurry ? null : cover(), me = r;
    if (hurry && me.spare) me.spare.style.visibility = 'hidden';
    r.busy = true;
    r.waitingSince = performance.now();
    try {
      if (inChapter) setPage(next, 0, 220);
      else if (!await show(ch, direction > 0 ? {} : { end: true })) return;    // given up on by the reader
    } catch (error) {
      if (ghost) ghost.style.visibility = 'hidden';
      if (r === me) setPage(me.page);                  // put the page we were on back
      throw error;
    } finally {
      me.busy = false;
      me.view.style.transform = 'none';
    }
    if (r !== me) return;
    animate(ghost, direction, from);
    const queued = me.queued;
    me.queued = 0;
    if (queued) turn(queued);
    return;
  }
  setPage(r.page, 160);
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
    if (!node.length) continue;           // highlighting can leave empty pieces behind
    const length = plain(node.data).length;
    if (!length) continue;
    list.push({ node, start, length });
    start += length;
  }
  return list;
}
function rangeAt(nodes, off) {
  const range = document.createRange();
  if (!nodes.length) return range;        // a page that holds only pictures
  let i = nodes.length - 1;
  while (i > 0 && nodes[i].start > off) i--;
  const at = inDom(nodes[i].node.data, Math.max(0, Math.min(off - nodes[i].start, nodes[i].length - 1)));
  range.setStart(nodes[i].node, at);
  range.setEnd(nodes[i].node, at + 1);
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
  let low = 0, high = nodes.at(-1).start + nodes.at(-1).length;
  while (low < high) {                                   // binary search for the first letter on this page
    const mid = (low + high) >> 1;
    const rect = rangeAt(nodes, mid).getClientRects()[0];
    const hidden = rect && (scrolling() ? rect.top < r.view.getBoundingClientRect().top - 2 : pageOfRect(rect) < r.page);
    if (hidden) low = mid + 1; else high = mid;
  }
  return low;
}

// ---- page numbers ----
// A part's page count is only a guess until it is laid out. Put in the real number and take the difference
// from a part not yet visited, so the total stays the same and the numbers do not repeat or skip.
function fitTotal(ch, came) {
  const est = r.est;
  if (!est) return;
  const seen = est.seen ||= new Set();
  let extra = r.pages - est[ch];
  est[ch] = r.pages;
  seen.add(ch);
  const step = came === ch + 1 ? -1 : 1;          // going back a part: adjust the parts before it
  for (let i = ch + step; extra && i >= 0 && i < est.length; i += step) {
    if (seen.has(i)) continue;
    const take = Math.min(extra, est[i] - 1);
    est[i] -= take;
    extra -= take;
  }
}
function numbers() {
  let before = 0, total = 0;
  r.book.lengths.forEach((length, i) => {
    const pages = r.est?.[i] ?? 1;
    if (i < r.ch) before += pages;
    total += pages;
  });
  const last = r.ch === r.book.lengths.length - 1 && r.page >= r.pages - 1;
  return { current: last ? total : Math.min(total, before + r.page + 1), total };
}
const totalChars = () => r.book.lengths.reduce((a, b) => a + b, 0) || 1;
const charsBefore = () => r.book.lengths.slice(0, r.ch).reduce((a, b) => a + b, 0);

// The chapter's own name: a leading "Chapter 3:" is left out when a name follows it.
const chapterName = ch => ([...r.book.toc].reverse().find(t => t.ch <= ch)?.title || '').replace(/^\s*(?:chapter|அத்தியாயம்)\s*\d+\s*[:.\-–—]\s*(?=\S)/i, '');

function status() {
  const { current, total } = numbers();
  const last = r.ch === r.book.lengths.length - 1 && r.page === r.pages - 1;
  r.book.percent = last ? 100 : Math.floor((charsBefore() + r.off) / totalChars() * 100);
  const name = chapterName(r.ch) || r.book.title;
  r.root.querySelectorAll('.counter').forEach(n => { n.textContent = `${current}/${total}`; });
  r.root.querySelectorAll('.chapname').forEach(n => { n.textContent = name; });
  $('.percent', r.root).textContent = r.book.percent + '%';
  const range = $('input[type=range]', r.root);
  range.max = total;
  range.value = current;
  const marked = r.notes.some(n => n.type === 'bookmark' && n.ch === r.ch && pageOfOffset(n.start) === r.page);
  $('[data-act=bookmark]', r.root).classList.toggle('active', marked);
  if (r.landed && r.landed !== `${r.ch}:${r.page}`) forget();      // reading on: the old place is no longer needed
}

function save() {
  if (!r || r.off === undefined) return;
  r.book.pos = { ch: r.ch, off: r.off };
  db.put('books', r.book).catch(report);
}

// The page total is worked out once, before the first page appears, and then stays the same.
// A small book is counted exactly. For a big one, three sample chapters show how much text fits
// on a page, so there is nothing running in the background while you read.
const EXACT_PARTS = 6;
const layoutKey = () => JSON.stringify([4, r.view.clientWidth, r.view.clientHeight, settings.size, settings.line, settings.margin, settings.font, settings.align, settings.hyphen, scrolling(), settings.bookstyle]);
async function estimate() {
  const me = r, token = r.layout = uid(), box = $('.measure', r.root), { book } = r;
  const key = layoutKey(), store = `liboo-pages-${book.id}`;
  try {
    const saved = JSON.parse(localStorage.getItem(store));
    if (saved?.key === key && saved.est.length === book.lengths.length) { r.est = saved.est; return; }
  } catch {}
  const stale = () => !r || r.layout !== token;
  const measure = async (i, pictures) => {
    const data = await part(me, i, () => !stale());
    if (stale()) return 0;
    box.innerHTML = data.html.replace(/<img[^>]*>/g, pictures ? '<p class="imgspace"></p>' : '');
    if (settings.bookstyle === 'on') hyphenate(box);
    setColumns(box);
    const pages = countPages(box);
    box.replaceChildren();
    return pages;
  };
  const est = [];
  if (book.lengths.length <= EXACT_PARTS) {
    for (let i = 0; i < book.lengths.length; i++) est[i] = await measure(i, true);
  } else {
    const long = book.lengths.map((n, i) => i).filter(i => book.lengths[i] > 3000);
    let pages = 0, characters = 0;
    for (const i of new Set([.2, .5, .8].map(at => long[Math.floor(long.length * at)]))) {
      if (i === undefined) continue;
      pages += await measure(i, false);
      if (stale()) return;
      characters += book.lengths[i];
    }
    const perChar = characters ? pages / characters
      : .5 * settings.size * settings.size * settings.line / Math.max(1, textWidth() * r.view.clientHeight);
    book.lengths.forEach((n, i) => { est[i] = Math.max(1, Math.round(n * perChar + (book.pictures?.[i] || 0) * .8)); });
  }
  if (stale()) return;
  r.est = est;
  try { localStorage.setItem(store, JSON.stringify({ key, est })); } catch {}
}

async function relayout() {
  if (!r) return;
  flush();
  const off = r.off;
  applyLook();
  await fontsReady();
  if (!r) return;
  forget();                                   // page numbers change with the layout
  r.view.scrollTop = 0;
  await estimate();
  if (!r) return;
  await show(r.ch, { off });
}

async function goPage(target) {
  const me = r;
  if (!me) return;
  let left = Math.max(1, Math.floor(target) || 1);
  for (let i = 0; i < r.book.lengths.length; i++) {
    const pages = r.est?.[i] ?? 1;
    if (left <= pages || i === r.book.lengths.length - 1) {
      remember();
      if (!await show(i) || r !== me) return;
      setPage(Math.min(left, r.pages) - 1);
      return landed();
    }
    left -= pages;
  }
}

// After a jump (slider, contents, search) the menu offers the place you came from, until you read on.
function remember() {
  if (!r) return;
  flush();
  r.from ||= { ch: r.ch, off: r.off, page: numbers().current };      // several jumps in a row keep the first place
  r.landed = null;
}
function landed() {
  if (!r) return;
  flush();
  if (!r.from) return;
  if (r.from.page === numbers().current) return forget();
  r.landed = `${r.ch}:${r.page}`;
  const button = $('.backjump', r.root);
  button.innerHTML = `${icon('undo')}<span>Page ${r.from.page}</span>`;
  button.setAttribute('aria-label', `Back to page ${r.from.page}`);
  button.hidden = false;
}
function forget() {
  r.from = r.landed = null;
  $('.backjump', r.root).hidden = true;
}
async function jump(ch, at) { if (!r) return; remember(); if (await show(ch, at)) landed(); }

// ---- touch: tap edges to turn, tap the middle for the menu, drag to swipe ----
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
    if (e.target.closest('button, .top, .bottom, .selbar, .findbar')) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) {                                     // two fingers: change the text size
      pinch = { from: spread() || 1, size: settings.size };
      start = null;
      setPage(r.page);
      return;
    }
    r.touched = Date.now();
    if (r.gliding) { halt(); r.view.scrollLeft = r.page * r.step; }   // a new swipe starts from a whole page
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
    if (!start || r.busy || !window.getSelection().isCollapsed) return;   // do not drag a page that is still loading
    const dx = e.clientX - start.x;
    if (!start.drag && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(e.clientY - start.y)) {
      start.drag = r.dragging = true;
      view.setPointerCapture(e.pointerId);
    }
    if (!start.drag || !moves() || settings.anim === 'vertical' || (flicking() && settings.anim !== 'slide')) return;
    r.touched = Date.now();
    if (settings.anim === 'slide') {
      const to = r.page * r.step - dx, inside = Math.max(0, Math.min(to, (r.pages - 1) * r.step));
      r.view.scrollLeft = inside;
      r.view.style.transform = to === inside ? 'none' : `translateX(${inside - to}px)`;    // past the end of the chapter
    } else r.view.style.transform = `translateX(${dx}px)`;
  });
  // However the touch ends, the page must never be left half way.
  const settleBack = () => { if (r) r.dragging = false; if (start?.drag && r) setPage(r.page, 160); start = null; };
  view.addEventListener('pointercancel', e => { lift(e); settleBack(); });
  // (A child losing its automatic touch capture bubbles up here too, so only our own capture counts.)
  view.addEventListener('lostpointercapture', e => { if (e.target === view) setTimeout(settleBack); });
  view.addEventListener('pointerup', e => {
    if (lift(e) || !start) return;
    const { x, y, time } = start;
    const dx = e.clientX - x;
    // A very fast flick on a busy phone can arrive without any movement in between.
    const drag = start.drag || (window.getSelection().isCollapsed && Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(e.clientY - y));
    start = null;
    r.dragging = false;
    if (drag) {
      // A quick flick turns the page even when it is short.
      const far = Math.abs(dx) > view.clientWidth * .1, flick = Math.abs(dx) > 18 && Math.abs(dx) / (Date.now() - time) > .3;
      if (far || flick) turn(dx < 0 ? 1 : -1, settings.anim === 'vertical' ? 0 : dx); else setPage(r.page, 160);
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
  const marked = e.target.closest('mark');
  const hit = marked && r.notes.find(n => n.id === marked.dataset.id);
  if (hit) return highlightMenu(hit);
  const x = e.clientX / innerWidth;
  const side = settings.zones === 'left' ? -1 : 1;
  if (x < .2) return turn(-side);
  if (x > .8) return turn(side);
  r.root.classList.add('chrome');
}

async function follow(link) {
  const { file, anchor } = link.dataset, me = r;
  const ch = r.book.anchors[`${file}#${anchor}`] ?? r.book.files[file];
  if (ch === undefined) return;
  if (anchor && plain(link.textContent).trim().length <= 4) {            // short link text such as [1] is a footnote
    const { data } = await db.readPart(`${me.book.id}/${ch}`, () => r === me);
    if (r !== me || !data) return;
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
  const start = plain(head.toString()).length, text = plain(range.toString());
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
    for (const { node, start, length } of textNodes()) {
      const from = Math.max(note.start - start, 0), to = Math.min(note.end - start, length);
      if (from >= to) continue;
      const range = document.createRange(), mark = document.createElement('mark');
      range.setStart(node, inDom(node.data, from));
      range.setEnd(node, inDom(node.data, to - 1) + 1);
      mark.style.background = note.color;
      mark.dataset.id = note.id;
      range.surroundContents(mark);
    }
  }
}

// The words between two positions on the shown page, with a space wherever a new paragraph starts.
function preview(from, to) {
  const flow = r.root.querySelector('.view:not(.ghost) .flow'), walk = document.createTreeWalker(flow, NodeFilter.SHOW_TEXT);
  let at = 0, out = '', last = null, node;
  while ((node = walk.nextNode()) && at < to) {
    const data = plain(node.data), end = at + data.length;
    if (end > from) {
      const block = node.parentElement.closest('p,h1,h2,h3,h4,h5,h6,li,div,blockquote,td,pre,dt,dd');
      if (last && block !== last) out += ' ';
      last = block;
      out += data.slice(Math.max(0, from - at), to - at);
    }
    at = end;
  }
  return out.replace(/\s+/g, ' ').trim();
}

// The first words of a page, for a bookmark: cut between words, never inside one.
function opening(from) {
  const text = preview(from, from + 140);
  if (text.length <= 100) return text;
  const cut = text.lastIndexOf(' ', 100);
  return text.slice(0, cut > 40 ? cut : 100) + '…';
}

function highlight(start, end, writing = false) {
  const note = { id: uid(), bookId: r.book.id, type: 'highlight', ch: r.ch, start, end, text: preview(start, end) || r.text.slice(start, end), color: HIGHLIGHTS[0], note: '', date: today() };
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
      const me = r;
      // Highlighting exactly the same words again replaces the old one, so none hides beneath.
      const same = me.notes.filter(n => n.type === 'highlight' && n.ch === note.ch && n.start === note.start && n.end === note.end);
      note.note ||= same.find(n => n.note)?.note || '';
      await db.put('notes', note);
      for (const old of same) await db.del('notes', old.id);
      window.getSelection().removeAllRanges();
      await back();
      if (r !== me) return;
      r.notes = r.notes.filter(n => !same.includes(n));
      r.notes.push(note);
      show(r.ch, { off: r.off });
    },
  });
  if (writing) $('textarea', node).focus();
}

// Shown when a highlighted word is tapped: change its colour, or remove it.
function highlightMenu(note) {
  const me = r;
  const redraw = () => { if (r === me) show(r.ch, { off: r.off }); };
  const node = sheet(`<h2>Highlight</h2><p class="quote">${esc(note.text)}</p>${note.note ? `<p class="sm">Note: ${esc(note.note)}</p>` : ''}
    <div class="swatches">${HIGHLIGHTS.map((c, i) => `<button data-act="color" data-c="${c}" style="background:${c}" class="${c === note.color ? 'active' : ''}" aria-label="Colour ${i + 1}"></button>`).join('')}</div>
    <button class="btn red" data-act="remove">${note.note ? 'Remove highlight and note' : 'Remove highlight'}</button>`, {
    async color(button) {
      note.color = button.dataset.c;
      await db.put('notes', note);
      node.querySelectorAll('.swatches button').forEach(b => b.classList.toggle('active', b === button));
      redraw();
    },
    async remove() {
      await db.del('notes', note.id);
      await back();
      if (r !== me) return;
      r.notes = r.notes.filter(n => n !== note);
      redraw();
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
  const percent = t => Math.floor(r.book.lengths.slice(0, t.ch).reduce((a, b) => a + b, 0) / totalChars() * 100);
  const node = panel('Contents', `<div><span class="title big">${esc(r.book.title)}</span><small>${esc(r.book.author)}</small></div>`
    + toc.map((t, i) => `<button class="row toc ${i === current ? 'active' : ''}" data-act="go" data-i="${i}"><span class="grow title">${esc(t.title)}</span><small>${percent(t)}%</small></button>`).join(''));
  on(node, { async go(b) { const t = toc[b.dataset.i]; await back(); jump(t.ch, { anchor: t.anchor }); } });
  $('.row.active', node)?.scrollIntoView({ block: 'center' });
}

function remembered(add) {
  let list = [];
  try { list = JSON.parse(localStorage.getItem('liboo-searches') || '[]'); } catch {}
  if (add) localStorage.setItem('liboo-searches', JSON.stringify(list = [add, ...list.filter(q => q !== add)].slice(0, 6)));
  return list;
}

const FOUND_LIMIT = 500;

// Search results stay with the book: a bar steps from one match to the next, and the list opens where you were.
function search() {
  const node = panel('Search', `<form><input class="field" type="search" enterkeyhint="search" placeholder="Word, phrase or page number" aria-label="Search in book"></form><div class="history"></div><div class="results"></div>`);
  const results = $('.results', node), input = $('input', node);
  const me = r;
  let find = me.find;
  const row = (h, i) => `<button class="row text ${i === find.i ? 'active' : ''}" data-act="hit" data-i="${i}"><small>${esc(chapterName(h.ch))} · ${h.percent}%</small>…${h.html}…</button>`;
  const draw = done => {
    const page = /^\d+$/.test(find.query) ? Number(find.query) : 0;
    results.innerHTML = (page > 0 && page <= numbers().total ? `<button class="row" data-act="page" data-p="${page}">Go to page ${page}</button>` : '')
      + `<p class="sm">${find.hits.length}${find.hits.length === FOUND_LIMIT ? '+' : ''} results${done ? '' : ' · searching…'}</p>` + find.hits.map(row).join('');
  };
  async function run(mine) {
    const q = mine.query.toLowerCase(), total = totalChars();
    let before = 0, shown = 0;
    for (let ch = 0; ch < me.book.lengths.length && mine.hits.length < FOUND_LIMIT; ch++) {
      // Carry on after a result is chosen, so that "next" can reach the whole book.
      const wanted = () => r === me && find === mine && (node.isConnected || me.find === mine);
      const text = plain((await db.readPart(`${me.book.id}/${ch}`, wanted)).data?.text || '');
      if (!wanted()) return;
      const low = text.toLowerCase();
      for (let at = low.indexOf(q); at >= 0 && mine.hits.length < FOUND_LIMIT; at = low.indexOf(q, at + q.length)) {
        mine.hits.push({ ch, off: at, percent: Math.floor((before + at) / total * 100),
          html: `${esc(text.slice(Math.max(0, at - 40), at))}<b>${esc(text.slice(at, at + q.length))}</b>${esc(text.slice(at + q.length, at + q.length + 60))}` });
      }
      before += me.book.lengths[ch];
      if (node.isConnected && performance.now() - shown > 300) { shown = performance.now(); draw(false); }
    }
    mine.done = true;
    if (node.isConnected) draw(true);
    if (me.find === mine) { paintFound(); showFind(); }
  }
  $('form', node).onsubmit = e => {
    e.preventDefault();
    const query = input.value.trim();
    if (!query || r !== me) return;
    input.blur();
    remembered(query);
    drawHistory();
    find = { query, hits: [], i: -1, done: false };
    draw(false);
    run(find);
  };
  const drawHistory = () => {
    $('.history', node).innerHTML = `<div class="chips">${remembered().map(q => `<button class="chip" data-act="again" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>`;
  };
  drawHistory();
  on(node, {
    again(b) { input.value = b.dataset.q; $('form', node).requestSubmit(); },
    async hit(b) {
      const i = Number(b.dataset.i);
      me.find = find;
      await back();
      goHit(i);
    },
    async page(b) { await back(); goPage(Number(b.dataset.p)); },
  });
  if (find) {
    input.value = find.query;
    draw(find.done);
    $('.row.active', results)?.scrollIntoView({ block: 'center' });
  } else input.focus();
}

// A range over the letters from one position to another in the shown chapter.
function spanRange(nodes, from, to) {
  const first = rangeAt(nodes, from), last = rangeAt(nodes, to - 1);
  first.setEnd(last.endContainer, last.endOffset);
  return first;
}
function clearFound() {
  window.CSS?.highlights?.delete('found');
  window.CSS?.highlights?.delete('found-now');
}
function paintFound() {
  clearFound();
  const f = r?.find;
  if (!f || f.i < 0 || !window.Highlight || !CSS.highlights) return;
  const nodes = textNodes(), now = [], others = [];
  if (!nodes.length) return;
  f.hits.forEach((h, i) => { if (h.ch === r.ch) (i === f.i ? now : others).push(spanRange(nodes, h.off, h.off + f.query.length)); });
  CSS.highlights.set('found', new Highlight(...others));
  CSS.highlights.set('found-now', new Highlight(...now));
}
function showFind() {
  if (!r) return;
  const bar = $('.findbar', r.root), f = r.find;
  bar.hidden = !f || f.i < 0;
  if (bar.hidden) return;
  $('b', bar).textContent = `${f.i + 1} of ${f.hits.length}${f.hits.length === FOUND_LIMIT || !f.done ? '+' : ''}`;
  $('small', bar).textContent = f.query;
  $('[data-act=findprev]', bar).disabled = f.i === 0;
  $('[data-act=findnext]', bar).disabled = f.i >= f.hits.length - 1;
  // The bar moves to the top when it would hide the word.
  bar.classList.remove('up');
  const h = f.hits[f.i];
  if (h.ch === r.ch) {
    const rects = [...spanRange(textNodes(), h.off, h.off + f.query.length).getClientRects()];     // a hyphenated word has two
    const top = bar.getBoundingClientRect().top - 6, width = innerWidth;
    if (rects.some(rect => rect.bottom > top && rect.left < width && rect.right > 0)) bar.classList.add('up');
  }
}
async function goHit(i) {
  const f = r?.find, h = f?.hits[i];
  if (!h) return;
  const me = r;
  f.i = i;
  r.root.classList.remove('chrome');
  if (h.ch === r.ch && !scrolling() && !r.busy) {
    remember();
    setPage(pageOfOffset(h.off));
    landed();
    paintFound();
  } else await jump(h.ch, { off: h.off });
  if (r === me && me.find === f && f.i === i) showFind();
}

function notes(tab = 'bookmark') {
  const node = panel('Bookmarks and notes', `<div class="tabs"><button data-act="tab" data-t="bookmark">Bookmarks</button><button data-act="tab" data-t="highlight">Highlights</button><button data-act="tab" data-t="word">Words</button></div><div class="list"></div>`);
  const card = n => `<div class="card note" style="--mark:${esc(n.color || 'var(--line)')}"><button class="row text" data-act="go" data-id="${n.id}">${n.name ? `<b>${esc(n.name)}</b><br>` : ''}<span class="quote">${esc(n.text)}</span>${n.note ? `<small>Note: ${esc(n.note)}</small>` : ''}<small>${esc([chapterName(n.ch), n.date].filter(Boolean).join(' · '))}</small>${tab === 'bookmark' ? '' : ''}</button>
    <div class="tools"><button class="ib flat" data-act="remove" data-id="${n.id}" aria-label="Delete">${icon('close')}</button>${tab === 'bookmark' ? `<button class="ib flat" data-act="rename" data-id="${n.id}" aria-label="Rename">${icon('pen')}</button>` : ''}</div></div>`;
  const draw = async () => {
    node.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.t === tab));
    if (tab === 'word') {                           // words are saved from the translation sheet
      const words = (await db.notesOf(r.book.id)).filter(n => n.type === 'word');
      if (tab !== 'word') return;
      $('.list', node).innerHTML = words.map(w => `<div class="card between"><span class="grow"><span class="title">${esc(w.text)}</span><span class="ta sm2">${esc(w.ta)}</span></span><button class="ib flat" data-act="dropword" data-id="${w.id}" aria-label="Delete">${icon('close')}</button></div>`).join('') || '<p class="sm">Select a word, tap Translate, then save it.</p>';
      return;
    }
    const items = r.notes.filter(n => n.type === tab).sort((a, b) => a.ch - b.ch || a.start - b.start);
    $('.list', node).innerHTML = (tab === 'highlight' && items.length ? '<div class="chips"><button class="btn pri" data-act="export">Share all quotes</button><button class="btn" data-act="file">Save as a text file</button></div>' : '')
      + (items.map(card).join('') || '<p class="sm">Nothing saved yet.</p>');
  };
  const find = b => r?.notes.find(n => n.id === b.dataset.id);
  const quotes = () => r.notes.filter(n => n.type === 'highlight').map(n => `“${n.text}”${n.note ? `\nNote: ${n.note}` : ''}`).join('\n\n') + `\n\n— ${r.book.title}`;
  on(node, {
    tab(b) { tab = b.dataset.t; draw(); },
    async go(b) { const n = find(b); if (!n) return; await back(); jump(n.ch, { off: n.start }); },
    async remove(b) {
      const n = find(b), me = r;
      if (!n) return;
      await db.del('notes', n.id);
      if (r !== me) return;
      r.notes = r.notes.filter(x => x !== n);
      draw();
      show(r.ch, { off: r.off });
    },
    rename(b) {
      const n = find(b);
      const s = sheet(`<h2>Rename bookmark</h2><input class="field" aria-label="Name" value="${esc(n.name || '')}"><button class="btn pri" data-act="save">Save</button>`, {
        async save() { n.name = $('input', s).value.trim(); await db.put('notes', n); back(); draw(); },
      });
    },
    async dropword(b) { await db.del('notes', b.dataset.id); draw(); },
    export() { share(quotes()); },
    file() { saveFile(`${r.book.title} quotes`, quotes()); },
  });
  draw();
}

export function saveFile(name, text) {
  const file = `${name.replace(/[^\p{L}\p{M}\p{N} _-]/gu, '').slice(0, 60) || 'quotes'}.txt`;
  if (window.LibooNative?.saveText) return toast(window.LibooNative.saveText(file, text) ? `Saved to Downloads: ${file}` : 'The file could not be saved.');
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: file });
  link.click();
}

async function share(text) {
  // Android cannot hand very long text to another app.
  if (text.length > 100000) return toast('That is too much to share at once. Use “Save as a text file”.');
  if (window.LibooNative?.share) return window.LibooNative.share(text);    // Android's own share menu
  try {
    if (navigator.share) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast('Copied, ready to paste.'); }
  } catch (error) {
    if (error.name !== 'AbortError') toast('Sharing did not work on this phone.');
  }
}

let prefsTab = 'text';
export async function readingSettings(changed) {
  const fonts = await db.all('fonts');
  const active = (k, v) => String(settings[k]) === String(v) ? 'active' : '';
  const seg = (key, options) => `<div class="seg">${options.map(([v, label, pic, name]) => `<button class="${active(key, v)}" data-act="set" data-k="${key}" data-v="${v}" aria-label="${name || label}">${pic ? icon(pic) : ''}${label ? `<span>${label}</span>` : ''}</button>`).join('')}</div>`;
  const stepper = (key, label, text) => `<div class="line"><span class="label">${label}</span><div class="stepper"><button data-act="step" data-k="${key}" data-d="-1" aria-label="Less ${label}">${text?.[0] || '−'}</button><output data-out="${key}">${shown(key)}</output><button data-act="step" data-k="${key}" data-d="1" aria-label="More ${label}">${text?.[1] || '+'}</button></div></div>`;
  const toggle = (key, label, on, off) => `<button class="line switch" role="switch" aria-checked="${settings[key] === on}" data-act="flip" data-k="${key}" data-on="${on}" data-off="${off}"><span>${label}</span><i></i></button>`;
  const fontRow = (id, name, added) => `<div class="fl-row ${active('font', id)}"><button class="fl-pick" data-act="set" data-k="font" data-v="${esc(id)}"><span style='font-family:${esc(family(id))}'>${esc(name)}</span>${settings.font === id ? icon('check') : ''}</button>${added ? `<button class="fl-bin" data-act="askremove" data-v="${esc(id)}" aria-label="Remove ${esc(name)}">${icon('trash')}</button>` : ''}</div>`;
  let fontOpen = false;
  const fontList = () => `<div class="fl"><button class="fl-head" data-act="fontopen" aria-expanded="${fontOpen}"><b>Font</b><span>${esc(FONT_NAMES[settings.font] || settings.font)} ${fontOpen ? '▴' : '▾'}</span></button>${fontOpen ? `<div class="fl-list">${FONT_GROUPS.map(([label, ids]) => `<div class="fl-group">${label}</div>${ids.map(id => fontRow(id, FONT_NAMES[id])).join('')}`).join('')}${fonts.length ? `<div class="fl-group">Your fonts</div>${fonts.map(f => fontRow(f.name, f.name, true)).join('')}` : ''}</div>
    <label class="fl-add">${icon('plus')}<span>Add font</span><input type="file" accept=".ttf,.otf,.woff,.woff2" hidden></label>` : ''}</div>`;
  const OLD = [['parchment', 'Parchment'], ['paperback', 'Paperback'], ['manuscript', 'Manuscript'], ['ivory', 'Ivory'], ['newsprint', 'Newsprint'], ['candle', 'Candlelight']];
  const themeRow = () => `<button class="line switch" role="switch" aria-checked="${settings.oldbook === 'on'}" data-act="oldbook"><span>Old book themes</span><i></i></button>${settings.oldbook === 'on'
    ? `<div class="themes">${OLD.map(([t, name]) => `<button data-act="set" data-k="theme" data-v="${t}" class="${active('theme', t)}" aria-label="${name} theme"><i data-theme="${t}">Aa</i><span>${name}</span></button>`).join('')}</div>`
    : `<div class="swatches">${['white', 'rose', 'sepia', 'dark', 'black'].map(t => `<button data-act="set" data-k="theme" data-v="${t}" data-theme="${t}" class="${active('theme', t)}" aria-label="${t} theme"></button>`).join('')}</div>`}`;
  const shown = key => key === 'line' ? Number(settings.line).toFixed(1) : settings[key];
  const panes = {
    text: () => `${themeRow()}
      <div class="line">${icon('sun')}<input type="range" aria-label="Brightness" data-k="bright" min="5" max="100" step="5" value="${settings.bright}"><button class="chip ${active('autobright', 'on')}" data-act="auto">Auto</button></div>
      ${fontList()}
      ${stepper('size', 'Size', ['<span style="font-size:16px">A−</span>', 'A+'])}`,
    layout: () => `${stepper('line', 'Line spacing')}${stepper('margin', 'Margins')}
      ${settings.bookstyle === 'on' ? '' : `<div class="line"><span class="label">Alignment</span>${seg('align', [['left', '', 'left', 'Left'], ['justify', '', 'justify', 'Justify']])}</div>`}
      <div class="line"><span class="label">Orientation</span>${seg('orient', [['auto', 'Auto', 'rotate'], ['portrait', '', 'portrait', 'Portrait'], ['landscape', '', 'landscape', 'Landscape']])}</div>
      ${settings.bookstyle === 'on' ? '' : toggle('hyphen', 'Word breaking (hyphens)', 'auto', 'manual')}${toggle('clean', 'Text and nothing more', 'on', 'off')}
      <b>Page layout</b>${toggle('bookstyle', 'Book style: justified with hyphens', 'on', 'off')}`,
    controls: () => `<b>Page turn</b><div class="grid3">${[['slide', 'Shift'], ['overlay', 'Overlay'], ['withdraw', 'Withdraw'], ['vertical', 'Vertical'], ['scroll', 'Scrolling'], ['none', 'None']].map(([v, l]) => `<button class="chip ${active('anim', v)}" data-act="set" data-k="anim" data-v="${v}">${l}</button>`).join('')}</div>
      <div class="line"><span class="label">Edge taps</span>${seg('zones', [['left', 'Left = next'], ['normal', 'Right = next']])}<button class="ib" data-act="zones" aria-label="Show tap zones">${icon('touch')}</button></div>
      ${toggle('volume', 'Volume buttons turn pages', 'on', 'off')}`,
  };
  const node = sheet(`<div class="tabs">${[['text', 'Text', 'text'], ['layout', 'Layout', 'layout'], ['controls', 'Controls', 'touch']].map(([id, label, pic]) => `<button data-act="pane" data-t="${id}">${icon(pic)}<span>${label}</span></button>`).join('')}</div><div class="pane"></div>`);
  node.classList.add('clear');
  const box = $('.sheet', node), pane = $('.pane', node);
  box.classList.add('prefs');

  let waiting;
  const apply = () => { saveSettings(); clearTimeout(waiting); waiting = setTimeout(changed, 150); };
  const draw = () => {
    const scrolled = $('.fl-list', node)?.scrollTop;
    node.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.t === prefsTab));
    pane.innerHTML = panes[prefsTab]();
    const list = $('.fl-list', node);
    if (!list) return;
    // Keep the place in the list; when it has just been opened, start at the font in use.
    const row = $('.fl-row.active', list);
    list.scrollTop = scrolled ?? Math.max(0, (row?.offsetTop || 0) - 88);
    list.addEventListener('scroll', closeAsk, { passive: true });
  };
  const closeAsk = () => $('.fl-pop', node)?.remove();
  box.addEventListener('click', e => { if (!e.target.closest('.fl-pop, .fl-bin')) closeAsk(); });
  const step = (key, direction) => {
    const [min, max, by] = { size: [12, 34, 1], line: [1.2, 2.2, .1], margin: [8, 48, 2] }[key];
    settings[key] = Math.round(Math.max(min, Math.min(max, settings[key] + direction * by)) * 10) / 10;
    const out = $(`[data-out="${key}"]`, node);
    if (out) out.textContent = shown(key);
    apply();
  };
  // Holding − or + keeps changing the value.
  let holding, repeated = false;
  const stop = () => clearInterval(holding);
  pane.addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-act=step]');
    stop();
    repeated = false;
    if (!b) return;
    let ticks = 0;
    holding = setInterval(() => { if (++ticks > 3 && b.isConnected) { repeated = true; step(b.dataset.k, Number(b.dataset.d)); } }, 130);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(type => pane.addEventListener(type, stop));
  pane.addEventListener('contextmenu', e => e.preventDefault());

  on(node, {
    pane(b) { prefsTab = b.dataset.t; draw(); },
    step(b) { if (!repeated) step(b.dataset.k, Number(b.dataset.d)); repeated = false; },
    set(b) { settings[b.dataset.k] = b.dataset.v; draw(); apply(); },
    flip(b) { const { k, on: yes, off } = b.dataset; settings[k] = settings[k] === yes ? off : yes; draw(); apply(); },
    auto() { settings.autobright = settings.autobright === 'on' ? 'off' : 'on'; draw(); apply(); },
    oldbook() {
      // Each side remembers its own choice.
      if (settings.oldbook === 'on') { settings.oldtheme = settings.theme; settings.theme = settings.plaintheme || 'rose'; settings.oldbook = 'off'; }
      else { settings.plaintheme = settings.theme; settings.theme = settings.oldtheme || 'parchment'; settings.oldbook = 'on'; }
      draw(); apply();
    },
    fontopen() {
      fontOpen = !fontOpen;
      draw();
      if (fontOpen) box.scrollTop += $('.fl', node).getBoundingClientRect().top - $('.tabs', node).getBoundingClientRect().bottom;
    },
    askremove(b) {
      const name = b.dataset.v, card = $('.fl', node);
      closeAsk();
      const pop = el(`<div class="fl-pop" role="dialog" aria-label="Remove font"><b>Remove this font?</b><div><button data-act="keepfont">Cancel</button><button class="danger" data-act="removefont">Remove</button></div></div>`);
      pop.dataset.v = name;
      card.append(pop);
      const at = b.getBoundingClientRect(), from = card.getBoundingClientRect();
      pop.style.top = `${at.bottom - from.top + 2}px`;
      pop.scrollIntoView({ block: 'nearest' });
    },
    keepfont: closeAsk,
    async removefont() {
      const name = $('.fl-pop', node)?.dataset.v;
      closeAsk();
      const at = fonts.findIndex(f => f.name === name);
      if (at < 0) return;
      await db.del('fonts', name);
      fonts.splice(at, 1);
      for (const face of [...document.fonts]) if (face.family.replace(/^["']|["']$/g, '') === name) document.fonts.delete(face);
      if (settings.font === name) { settings.font = 'classic'; apply(); }
      draw();
      toast('Font removed.');
    },
    zones() {
      const left = settings.zones === 'left';
      const guide = el(`<div class="zones" aria-hidden="true"><div>${left ? 'Next' : 'Previous'}</div><div>Menu</div><div>${left ? 'Previous' : 'Next'}</div></div>`);
      document.body.append(guide);
      setTimeout(() => guide.remove(), 2500);
    },
  });
  pane.addEventListener('change', async e => {
    if (e.target.type === 'range') {
      settings.bright = Number(e.target.value);
      settings.autobright = 'off';
      draw();
      return apply();
    }
    const file = e.target.files?.[0];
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
  draw();
}

const actions = {
  exit: back,
  chrome: () => r.root.classList.toggle('chrome'),
  contents, search, notes: () => notes(),
  settings: () => readingSettings(() => { applyDevice(); relayout(); }),
  findprev() { if (r?.find) goHit(r.find.i - 1); },
  findnext() { if (r?.find) goHit(r.find.i + 1); },
  findlist: search,
  findclose() { if (!r) return; r.find = null; clearFound(); showFind(); },
  async bookmark() {
    const me = r;
    if (!me || me.off === undefined) return;          // still opening
    flush();
    const existing = r.notes.find(n => n.type === 'bookmark' && n.ch === r.ch && pageOfOffset(n.start) === r.page);
    if (existing) {
      await db.del('notes', existing.id);
      me.notes = me.notes.filter(n => n !== existing);
    } else {
      const note = { id: uid(), bookId: r.book.id, type: 'bookmark', ch: r.ch, start: r.off, text: opening(r.off) || 'Picture', date: today() };
      await db.put('notes', note);
      me.notes.push(note);
    }
    if (r === me) status();
  },
  prevch: () => r?.ch > 0 && jump(r.ch - 1),
  nextch: () => r && r.ch < r.book.lengths.length - 1 && jump(r.ch + 1),
  async jumpback() {
    const place = r?.from;
    if (!place) return;
    forget();
    await show(place.ch, { off: place.off });
  },
  'sel-copy': () => r?.selected && navigator.clipboard.writeText(r.selected.text).then(() => toast('Copied.'), () => toast('Could not copy.')),
  'sel-share': () => r?.selected && share(r.selected.text),
  'sel-highlight': () => r?.selected && highlight(r.selected.start, r.selected.end),
  'sel-note': () => r?.selected && highlight(r.selected.start, r.selected.end, true),
  'sel-translate': () => { const s = r?.selected; if (!s) return; translate(s.text, r.book, () => highlight(s.start, s.end)); },
};
