// PDF books: one page at a time, drawn on a canvas, with pinch zoom from 1x to 5x.
import * as db from './db.js';
import { $, esc, on, screen, back, toast, settings, native, icon } from './util.js';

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
  const root = screen(`
    <div class="pdfhead"><button class="ib" data-act="exit" aria-label="Back">${icon('back')}</button><h1>${esc(book.title)}</h1></div>
    <div class="pdfbox"><canvas aria-label="PDF page"></canvas></div>
    <div class="pdffoot"><input type="range" min="1" value="1" aria-label="Go to page">
      <div class="between"><button class="ib" data-act="prev" aria-label="Previous page">«</button><b class="counter">Opening…</b><button class="link" data-act="fit">Fit</button><button class="ib" data-act="next" aria-label="Next page">»</button></div></div>`,
    () => {
      closed = true;
      task?.cancel();
      doc?.destroy();
      native('setVolumeKeys', false);
      native('setOrientation', 'auto');
      delete window.libooKey;
      onExit();
    });
  root.classList.add('pdf');
  const box = $('.pdfbox', root), canvas = $('canvas', root), range = $('input', root);

  async function draw() {
    task?.cancel();
    const page = await doc.getPage(number);
    if (closed) return;
    const fit = box.clientWidth / page.getViewport({ scale: 1 }).width;
    const css = page.getViewport({ scale: fit * zoom });
    // Cap the picture size so deep zoom does not run the phone out of memory.
    const sharp = Math.min(devicePixelRatio, Math.sqrt(8e6 / (css.width * css.height)));
    const viewport = page.getViewport({ scale: fit * zoom * sharp });
    const next = Object.assign(document.createElement('canvas'), { width: viewport.width, height: viewport.height });
    task = page.render({ canvasContext: next.getContext('2d'), viewport });
    try { await task.promise; } catch (error) { if (error.name === 'RenderingCancelledException') return; throw error; }
    canvas.width = next.width;
    canvas.height = next.height;
    canvas.style.cssText = `width:${css.width}px;height:${css.height}px`;
    canvas.getContext('2d').drawImage(next, 0, 0);
    $('.counter', root).textContent = `${number}/${doc.numPages}`;
    range.value = number;
  }

  function go(target) {
    if (!doc) return;
    number = Math.max(1, Math.min(doc.numPages, target));
    box.scrollTo(0, 0);
    book.pos = { page: number - 1 };
    book.percent = Math.round(number / doc.numPages * 100);
    if (number === doc.numPages) book.finished = true;
    db.put('books', book);
    native('updateWidget', book.title, book.percent);
    draw();
  }

  on(root, { exit: back, prev: () => go(number - 1), next: () => go(number + 1), fit: () => { zoom = 1; draw(); } });
  range.onchange = () => go(Number(range.value));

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
    canvas.style.transform = `scale(${pinch.to / pinch.zoom})`;
  }, { passive: false });
  box.addEventListener('touchend', e => {
    if (pinch) {
      if (e.touches.length) return;
      zoom = pinch.to || zoom;
      pinch = null;
      toast(`${zoom.toFixed(1)}x`);
      return draw();
    }
    if (!start || zoom > 1) return;
    const dx = e.changedTouches[0].clientX - start.x, dy = e.changedTouches[0].clientY - start.y;
    start = null;
    if (Math.abs(dx) > box.clientWidth * .15 && Math.abs(dx) > Math.abs(dy)) go(number + (dx < 0 ? 1 : -1));
  });

  native('setVolumeKeys', settings.volume === 'on');
  native('setOrientation', settings.orient);
  window.libooKey = direction => go(number + direction);
  book.lastRead = Date.now();
  try {
    const blob = await db.get('images', `${book.id}/file`);
    doc = await load(await blob.arrayBuffer());
    if (closed) return doc.destroy();
    range.max = doc.numPages;
    go(number);
  } catch (error) {
    $('.counter', root).textContent = '';
    toast(error.message);
  }
}
