// PDF books: one page at a time, drawn on a canvas, with pinch zoom from 1x to 5x.
// A see-through text layer over the page lets you select words to translate, copy or highlight.
import * as db from './db.js';
import { $, el, esc, on, screen, sheet, back, toast, settings, native, icon, uid, today, report, friendly, note, onTop } from './util.js';
import { translate } from './translate.js';

const COLORS = ['#f9b4cc', '#e2c3f0', '#ffd9a8', '#cbe8d6', '#c2d9f5'];

let library;
async function pdfjs() {
  if (!library) {
    library = await import('../vendor/pdf/pdf.js');
    library.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf/pdf.worker.js', import.meta.url).href;
  }
  return library;
}
const vendor = name => new URL(`../vendor/pdf/${name}/`, import.meta.url).href;

async function load(buffer) {
  const lib = await pdfjs();
  try {
    return await lib.getDocument({
      data: buffer, isEvalSupported: false, cMapUrl: vendor('cmaps'), cMapPacked: true, standardFontDataUrl: vendor('standard_fonts'),
    }).promise;
  } catch (error) {
    throw new Error(error.name === 'PasswordException' ? 'This PDF needs a password.' : 'This PDF file is damaged.');
  }
}

// Used at import: page count, title, author and a picture of page 1 for the cover.
export async function readPdf(book, file) {
  const doc = await load(await file.arrayBuffer());
  const info = (await doc.getMetadata().catch(() => null))?.info;
  book.title = info?.Title?.trim() || book.title;
  book.author = info?.Author?.trim() || book.author;
  book.pages = doc.numPages;
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale: 300 / page.getViewport({ scale: 1 }).width });
  const canvas = Object.assign(document.createElement('canvas'), { width: viewport.width, height: viewport.height });
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  const cover = await new Promise(done => canvas.toBlob(done, 'image/jpeg', .8));
  await db.put('images', cover, `${book.id}/cover`);
  await db.put('images', file, `${book.id}/file`);
  book.cover = 'cover';
  await doc.destroy();
}

export async function openPdf(book, onExit) {
  let doc, number = (book.pos.page || 0) + 1, zoom = 1, task, closed = false;
  const notes = await db.notesOf(book.id);
  let marks = notes.filter(n => n.type === 'bookmark'), highlights = notes.filter(n => n.type === 'highlight' && n.rects);
  let drawing = 0, picked = null, drawnWidth = 0, resizing;
  const listeners = new AbortController();
  const root = screen(`
    <div class="pdfhead"><button class="ib" data-act="exit" aria-label="Back">${icon('back')}</button><h1 class="grow title">${esc(book.title)}</h1><button class="ib" data-act="find" aria-label="Search">${icon('search')}</button><button class="ib" data-act="marks" aria-label="Bookmarks">${icon('contents')}</button><button class="ib" data-act="mark" aria-label="Bookmark">${icon('bookmark')}</button></div>
    <div class="pdfbox"><div class="pdfpage"><canvas aria-label="PDF page"></canvas><div class="paint"></div><div class="textLayer"></div></div></div>
    <div class="selbar" hidden><button data-act="sel-translate">${icon('translate')}Translate</button><button data-act="sel-copy">${icon('copy')}Copy</button><button data-act="sel-highlight">${icon('pen')}Highlight</button></div>
    <div class="pdffoot"><input type="range" min="1" value="1" aria-label="Go to page">
      <div class="between"><button class="ib" data-act="prev" aria-label="Previous page">«</button><b class="counter">Opening…</b><button class="link" data-act="fit">Fit</button><button class="ib" data-act="next" aria-label="Next page">»</button></div></div>`,
    () => {
      closed = true;
      clearTimeout(resizing);
      localStorage.removeItem('liboo-open');
      listeners.abort();
      task?.cancel();
      doc?.destroy();
      native('setVolumeKeys', false);
      native('setOrientation', 'auto');
      delete window.libooKey;
      onExit();
    });
  root.classList.add('pdf');
  const box = $('.pdfbox', root), sheetPage = $('.pdfpage', root), canvas = $('canvas', root), range = $('input', root);
  const layer = $('.textLayer', root), paint = $('.paint', root);

  // Highlights are kept as fractions of the page, so they stay in place at any zoom.
  function paintHighlights() {
    paint.innerHTML = highlights.filter(h => h.page === number).flatMap(h => h.rects.map(([x, y, w, height]) =>
      `<i style="left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${height * 100}%;background:${esc(h.color)}"></i>`)).join('');
  }

  const draw = () => paintPage().catch(error => {
    if (closed || error.name === 'RenderingCancelledException') return;
    note(`PDF page ${number} zoom ${zoom} width ${box.clientWidth}: ${error.name}: ${error.message}`);
    report(friendly('This page could not be shown.'));
  });
  async function paintPage() {
    if (!doc) return;                              // still opening
    task?.cancel();
    const mine = ++drawing;
    const page = await doc.getPage(number);
    if (closed) return;
    drawnWidth = box.clientWidth;
    const fit = drawnWidth / page.getViewport({ scale: 1 }).width;
    const css = page.getViewport({ scale: fit * zoom });
    // Cap the picture size so deep zoom does not run the phone out of memory.
    const sharp = Math.min(devicePixelRatio, Math.sqrt(8e6 / (css.width * css.height)));
    const viewport = page.getViewport({ scale: fit * zoom * sharp });
    const next = Object.assign(document.createElement('canvas'), { width: viewport.width, height: viewport.height });
    task = page.render({ canvasContext: next.getContext('2d'), viewport });
    try { await task.promise; } catch (error) { if (error.name === 'RenderingCancelledException') return; throw error; }
    if (closed || mine !== drawing) return;
    window.getSelection().removeAllRanges();
    layer.replaceChildren();
    paint.replaceChildren();
    sheetPage.style.cssText = `width:${css.width}px;height:${css.height}px`;
    canvas.width = next.width;
    canvas.height = next.height;
    canvas.getContext('2d').drawImage(next, 0, 0);
    $('.counter', root).textContent = `${number}/${doc.numPages}`;
    range.value = number;
    $('[data-act=mark]', root).classList.toggle('active', marks.some(m => m.page === number));
    paintHighlights();
    const lib = await pdfjs(), content = await page.getTextContent();
    if (closed || mine !== drawing) return;
    layer.style.setProperty('--scale-factor', css.scale);
    await new lib.TextLayer({ textContentSource: content, container: layer, viewport: css }).render().catch(() => {});
    if (mine === drawing) layer.style.width = layer.style.height = '100%';
  }

  function go(target) {
    if (!doc) return;
    number = Math.max(1, Math.min(doc.numPages, target));
    box.scrollTo(0, 0);
    book.pos = { page: number - 1 };
    book.percent = Math.round(number / doc.numPages * 100);
    if (number === doc.numPages) book.finished = true;
    db.put('books', book).catch(report);
    native('updateWidget', book.title, book.percent);
    draw();
  }

  const pageText = async n => (await (await doc.getPage(n)).getTextContent()).items.map(i => i.str + (i.hasEOL ? ' ' : '')).join('');

  async function mark() {
    const old = marks.find(m => m.page === number);
    if (old) {
      await db.del('notes', old.id);
      marks = marks.filter(m => m !== old);
    } else {
      const note = { id: uid(), bookId: book.id, type: 'bookmark', page: number, date: today() };
      await db.put('notes', note);
      marks.push(note);
    }
    $('[data-act=mark]', root).classList.toggle('active', !old);
  }
  function list() {
    const byPage = (a, b) => a.page - b.page;
    sheet(`<h2>Bookmarks</h2>${marks.sort(byPage).map(m => `<button class="row" data-act="open" data-p="${m.page}">Page ${m.page}<small>${m.date}</small></button>`).join('') || '<p class="sm">No bookmarks yet.</p>'}
      <h2>Highlights</h2>${highlights.sort(byPage).map(h => `<div class="card"><button class="row text" data-act="open" data-p="${h.page}"><span style="background:${esc(h.color)};color:#2a1630">${esc(h.text)}</span><small>Page ${h.page}</small></button><button class="link red" data-act="remove" data-id="${h.id}">Delete</button></div>`).join('') || '<p class="sm">Select words on a page to highlight them.</p>'}`, {
      async open(b) { await back(); go(Number(b.dataset.p)); },
      async remove(b) {
        await db.del('notes', b.dataset.id);
        highlights = highlights.filter(h => h.id !== b.dataset.id);
        paintHighlights();
        list();
      },
    });
  }
  function find() {
    if (!doc) return;
    let round = 0;
    const node = sheet(`<h2>Search this PDF</h2><form><input class="field" type="search" aria-label="Word, phrase or page number" placeholder="Word, phrase or page number"></form><p class="sm" aria-live="polite"></p><div class="results"></div>`, {
      async hit(b) { round++; await back(); go(Number(b.dataset.p)); },
    });
    const info = $('p', node), results = $('.results', node);
    $('form', node).onsubmit = async e => {
      e.preventDefault();
      const query = $('input', node).value.trim().toLowerCase(), mine = ++round;
      if (!query) return;
      results.innerHTML = /^\d+$/.test(query) && query > 0 && query <= doc.numPages ? `<button class="row" data-act="hit" data-p="${query}">Go to page ${query}</button>` : '';
      let found = 0;
      for (let n = 1; n <= doc.numPages && found < 100; n++) {
        const text = await pageText(n).catch(() => '');
        if (mine !== round || !node.isConnected || closed) return;
        const at = text.toLowerCase().indexOf(query);
        if (at >= 0) {
          found++;
          results.insertAdjacentHTML('beforeend', `<button class="row text" data-act="hit" data-p="${n}"><small>Page ${n}</small>…${esc(text.slice(Math.max(0, at - 40), at + query.length + 60))}…</button>`);
        }
        info.textContent = `Searched ${n} of ${doc.numPages} pages. ${found} found.`;
      }
    };
  }
  function selected() {
    const s = window.getSelection();
    if (s.isCollapsed || !layer.contains(s.anchorNode) || !layer.contains(s.focusNode)) return null;
    const text = s.toString().replace(/\s+/g, ' ').trim(), page = sheetPage.getBoundingClientRect();
    const rects = [...s.getRangeAt(0).getClientRects()].filter(r => r.width > 1 && r.height > 1 && r.width < page.width * .98 && r.height < page.height * .2)
      .map(r => [(r.left - page.left) / page.width, (r.top - page.top) / page.height, r.width / page.width, r.height / page.height]);
    return text ? { text, rects, page: number } : null;
  }
  document.addEventListener('selectionchange', () => {
    const found = selected();
    if (found) picked = found;
    $('.selbar', root).hidden = !found;
  }, { signal: listeners.signal });

  function highlight(at) {
    let color = COLORS[0];
    const node = sheet(`<h2>Highlight</h2><p class="quote">${esc(at.text)}</p>
      <div class="swatches">${COLORS.map((c, i) => `<button data-act="color" data-c="${c}" style="background:${c}" class="${i ? '' : 'active'}" aria-label="Colour ${i + 1}"></button>`).join('')}</div>
      <button class="btn pri" data-act="save">Save</button>`, {
      color(button) {
        color = button.dataset.c;
        node.querySelectorAll('.swatches button').forEach(b => b.classList.toggle('active', b === button));
      },
      async save() {
        const note = { id: uid(), bookId: book.id, type: 'highlight', page: at.page, text: at.text, rects: at.rects, color, date: today() };
        await db.put('notes', note);
        highlights.push(note);
        window.getSelection().removeAllRanges();
        paintHighlights();
        back();
      },
    });
  }

  // Shown when a highlighted part is tapped: change its colour, or remove it.
  function highlightMenu(h) {
    const node = sheet(`<h2>Highlight</h2><p class="quote">${esc(h.text)}</p>
      <div class="swatches">${COLORS.map((c, i) => `<button data-act="color" data-c="${c}" style="background:${c}" class="${c === h.color ? 'active' : ''}" aria-label="Colour ${i + 1}"></button>`).join('')}</div>
      <button class="btn red" data-act="remove">Remove highlight</button>`, {
      async color(button) {
        h.color = button.dataset.c;
        await db.put('notes', h);
        node.querySelectorAll('.swatches button').forEach(b => b.classList.toggle('active', b === button));
        paintHighlights();
      },
      async remove() {
        await db.del('notes', h.id);
        highlights = highlights.filter(x => x !== h);
        paintHighlights();
        back();
      },
    });
  }
  sheetPage.addEventListener('click', e => {
    if (!window.getSelection().isCollapsed) return;
    const page = sheetPage.getBoundingClientRect(), x = (e.clientX - page.left) / page.width, y = (e.clientY - page.top) / page.height;
    const hit = highlights.findLast(h => h.page === number && h.rects.some(([l, t, w, height]) => x >= l && x <= l + w && y >= t && y <= t + height));
    if (hit) highlightMenu(hit);
  });

  on(root, {
    'sel-translate': () => { const at = picked; if (!at) return; translate(at.text, book, () => highlight(at)); },
    'sel-copy': () => picked && navigator.clipboard.writeText(picked.text).then(() => toast('Copied.'), () => toast('Could not copy.')),
    'sel-highlight': () => picked && highlight(picked),
    exit: back, prev: () => go(number - 1), next: () => go(number + 1), fit: () => { zoom = 1; draw(); }, mark, marks: list, find });
  range.onchange = () => go(Number(range.value));

  // Draw the page again when the phone is turned, so it fills the new width.
  addEventListener('resize', () => {
    clearTimeout(resizing);
    resizing = setTimeout(() => {
      if (closed || !box.clientWidth || box.clientWidth === drawnWidth) return;
      box.scrollTo(0, 0);
      draw();
    }, 200);
  }, { signal: listeners.signal });

  // One finger swipes between pages (or moves around when zoomed); two fingers zoom.
  let start = null, pinch = null;
  const spread = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  box.addEventListener('touchstart', e => {
    if (e.touches.length === 2) { pinch = { from: spread(e.touches) || 1, zoom }; start = null; }
    else start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, { passive: true });
  box.addEventListener('touchmove', e => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    pinch.to = Math.max(1, Math.min(5, pinch.zoom * spread(e.touches) / pinch.from));
    sheetPage.style.transform = `scale(${pinch.to / pinch.zoom})`;
  }, { passive: false });
  box.addEventListener('touchcancel', () => { pinch = start = null; sheetPage.style.transform = ''; });
  box.addEventListener('touchend', e => {
    if (pinch) {
      if (e.touches.length) return;
      zoom = pinch.to || zoom;
      pinch = null;
      sheetPage.style.transform = '';
      toast(`${zoom.toFixed(1)}x`);
      return draw();
    }
    if (!start || zoom > 1 || !window.getSelection().isCollapsed) return;
    const dx = e.changedTouches[0].clientX - start.x, dy = e.changedTouches[0].clientY - start.y;
    start = null;
    if (Math.abs(dx) > box.clientWidth * .15 && Math.abs(dx) > Math.abs(dy)) go(number + (dx < 0 ? 1 : -1));
  });

  native('setVolumeKeys', settings.volume === 'on');
  native('setOrientation', settings.orient);
  window.libooKey = direction => { if (onTop(root)) go(number + direction); };
  book.lastRead = Date.now();
  try {
    const blob = await db.get('images', `${book.id}/file`);
    if (!blob) throw friendly('This PDF is missing. Delete it and import it again.');
    doc = await load(await blob.arrayBuffer());
    if (closed) return doc.destroy();
    range.max = doc.numPages;
    go(number);
    localStorage.setItem('liboo-open', book.id);
  } catch (error) {
    if (closed) return;
    $('.counter', root).textContent = '';
    toast(error.message);
  }
}
