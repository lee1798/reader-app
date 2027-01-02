// Turns EPUB, MOBI, TXT and HTML files into clean chapters.
import * as db from './db.js';
import { readPdf } from './pdf.js';
import { openZip } from './zip.js';
import { openMobi } from './mobi.js';
import { restored } from './backup.js';
import { friendly, note } from './util.js';

const PART_LIMIT = 40000;   // characters; bigger chapters are split so pages stay fast
const PART_IMAGES = 12;     // and no more pictures than this are held at once
const WHOLE_HASH = 32 * 1024 * 1024;
const KEEP = new Set('p h1 h2 h3 h4 h5 h6 div section blockquote ul ol li em i strong b u s br hr sup sub span a img table tbody tr td th pre code figure figcaption'.split(' '));
const DROP = new Set('script style iframe object embed form input button video audio link meta title head noscript template'.split(' '));
const COLORS = ['#7a2e8e', '#e8588a', '#a05ab5', '#5e2a6e'];

const resolve = (base, href) => {
  const path = new URL(href || '', 'http://z/' + base).pathname.slice(1);
  try { return decodeURIComponent(path); } catch { return path; }      // a stray % in a file name
};

// Covers are shown small, so keep them small: large ones can use up the phone's memory.
async function thumbnail(blob) {
  try {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, 600 / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && blob.size < 300000) return blob;
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
    const paper = canvas.getContext('2d');
    paper.fillStyle = '#fff';
    paper.fillRect(0, 0, canvas.width, canvas.height);
    paper.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise(done => canvas.toBlob(small => done(small || blob), 'image/jpeg', .85));
  } catch {
    return blob;
  }
}

// Book files are untrusted: build a brand new tree that only has safe tags and attributes.
function clean(node, out, path) {
  for (const child of node.childNodes) {
    if (child.nodeType === 3) { out.append(child.textContent); continue; }
    if (child.nodeType !== 1) continue;
    let tag = child.localName.toLowerCase();
    if (DROP.has(tag)) continue;
    if (tag === 'image') tag = 'img';                       // SVG cover pages
    if (!KEEP.has(tag)) { clean(child, out, path); continue; }
    const el = document.createElement(tag);
    if (child.id) el.dataset.id = child.id;
    if (tag === 'img') {
      const src = child.getAttribute('src') || child.getAttribute('xlink:href') || child.getAttribute('href');
      if (!src || /^[a-z]+:/i.test(src)) continue;          // never load remote images
      el.dataset.img = resolve(path, src);
      el.alt = child.getAttribute('alt') || '';
    }
    const href = tag === 'a' && child.getAttribute('href');
    if (href && !/^[a-z]+:/i.test(href)) {
      const [file, anchor] = href.split('#');
      el.dataset.file = file ? resolve(path, file) : path;
      if (anchor) el.dataset.anchor = anchor;
    }
    clean(child, el, path);
    out.append(el);
  }
}

// Very large blocks are opened up, so that no part is too big for a phone to lay out.
// Merged multi-volume books often wrap a whole volume in one or two boxes.
function* pieces(node) {
  for (const child of [...node.childNodes]) {
    if (child.nodeType === 3 && child.length > PART_LIMIT) {
      let rest = child.data;
      while (rest) {
        let cut = rest.length <= PART_LIMIT / 4 ? rest.length : rest.lastIndexOf(' ', PART_LIMIT / 4) + 1;
        if (!cut) cut = PART_LIMIT / 4;
        const p = document.createElement('p');
        p.textContent = rest.slice(0, cut);
        rest = rest.slice(cut);
        yield p;
      }
    } else if (child.nodeType === 1 && child.firstChild && (child.textContent.length > PART_LIMIT || child.getElementsByTagName('img').length > PART_IMAGES)) {
      if (child.dataset.id) {                      // keep the link target of the box we are opening
        const mark = document.createElement('span');
        mark.dataset.id = child.dataset.id;
        yield mark;
      }
      yield* pieces(child);
    } else yield child;
  }
}

function split(root) {
  if (root.textContent.length <= PART_LIMIT && root.getElementsByTagName('img').length <= PART_IMAGES) return [root];
  const parts = [document.createElement('div')];
  let size = 0, images = 0;
  for (const node of pieces(root)) {
    const length = node.textContent.length;
    const pictures = node.nodeName === 'IMG' ? 1 : node.getElementsByTagName?.('img').length || 0;
    if ((size || images) && (size + length > PART_LIMIT || images + pictures > PART_IMAGES)) {
      parts.push(document.createElement('div'));
      size = images = 0;
    }
    parts.at(-1).append(node);
    size += length;
    images += pictures;
  }
  return parts;
}

async function addChapters(book, root, path, title) {
  const saved = [];
  for (const part of split(root)) {
    const length = part.textContent.length;
    if (!length && !part.querySelector('img')) continue;
    const index = book.lengths.length;
    book.files[path] ??= index;
    part.querySelectorAll('[data-id]').forEach(el => { book.anchors[path + '#' + el.dataset.id] = index; });
    saved.push([`${book.id}/${index}`, { html: part.innerHTML, text: part.textContent, title }]);
    book.pictures.push(part.querySelectorAll('img').length);
    book.lengths.push(length);
  }
  await db.putMany('chapters', saved);
}

const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };

// Pictures stay inside the EPUB and are taken out only when a page needs them.
// (Books imported by an earlier version have them saved one by one.)
export function pictureReader(bookId) {
  let zip;
  const recent = new Map();                      // the last few pictures, so flipping back and forth is quick
  return path => {
    let found = recent.get(path);
    if (!found) {
      recent.set(path, found = fetchPicture(path));
      found.then(blob => blob || recent.delete(path), () => recent.delete(path));
      if (recent.size > 16) recent.delete(recent.keys().next().value);
    }
    return found;
  };
  async function fetchPicture(path) {
    for (let attempt = 0; ; attempt++) {
      try {
        const saved = await db.get('images', `${bookId}/${path}`);
        if (saved) return saved;
        zip ||= db.get('images', `${bookId}/file`).then(file => file && openZip(file));
        const book = await zip;
        if (!book) zip = null;                        // not there this time: ask again later
        else return book.has(path) ? new Blob([await book.blob(path)], { type: TYPES[path.split('.').pop().toLowerCase()] || '' }) : null;
      } catch (error) {
        zip = null;
        if (attempt >= 2) throw error;
      }
      if (attempt >= 2) return null;
      await new Promise(done => setTimeout(done, 400 * (attempt + 1)));
    }
  }
}

async function readEpub(book, file, progress) {
  const zip = await openZip(file);
  const xml = async name => {
    if (!zip.has(name)) throw new Error('This EPUB is damaged: a part is missing.');
    return new DOMParser().parseFromString(await zip.text(name), 'application/xml');
  };
  if (zip.has('META-INF/encryption.xml') && zip.has('META-INF/rights.xml')) throw new Error('This book is copy-protected (DRM).');

  const container = await xml('META-INF/container.xml');
  const opfPath = container.getElementsByTagNameNS('*', 'rootfile')[0]?.getAttribute('full-path');
  const opf = await xml(opfPath);
  const tags = (doc, name) => [...doc.getElementsByTagNameNS('*', name)];
  book.title = tags(opf, 'title')[0]?.textContent.trim() || book.title;
  book.author = tags(opf, 'creator')[0]?.textContent.trim() || book.author;

  const items = new Map(tags(opf, 'item').map(i => [i.getAttribute('id'), {
    path: resolve(opfPath, i.getAttribute('href')),
    type: i.getAttribute('media-type'),
    props: i.getAttribute('properties') || '',
  }]));
  const spine = tags(opf, 'itemref').map(r => items.get(r.getAttribute('idref'))).filter(Boolean);

  // Table of contents: EPUB 3 "nav" first, then the older NCX.
  const list = [];
  const nav = [...items.values()].find(i => i.props.includes('nav'));
  const ncx = [...items.values()].find(i => i.type === 'application/x-dtbncx+xml');
  const addEntry = (from, href, title) => {
    const [file, anchor] = href.split('#');
    list.push({ path: resolve(from, file), anchor, title: title.trim() });
  };
  if (nav && zip.has(nav.path)) {
    const doc = new DOMParser().parseFromString(await zip.text(nav.path), 'text/html');
    const toc = [...doc.querySelectorAll('nav')].find(n => n.getAttribute('epub:type') === 'toc') || doc.querySelector('nav');
    toc?.querySelectorAll('a[href]').forEach(a => addEntry(nav.path, a.getAttribute('href'), a.textContent));
  }
  if (!list.length && ncx) {
    tags(await xml(ncx.path), 'navPoint').forEach(p => {
      const src = tags(p, 'content')[0]?.getAttribute('src');
      if (src) addEntry(ncx.path, src, tags(p, 'text')[0]?.textContent || '');
    });
  }

  for (const [n, item] of spine.entries()) {
    if (!zip.has(item.path)) continue;
    const doc = new DOMParser().parseFromString(await zip.text(item.path), 'text/html');
    const root = document.createElement('div');
    clean(doc.body, root, item.path);
    await addChapters(book, root, item.path, list.find(t => t.path === item.path)?.title);
    progress?.(n + 1, spine.length);
  }

  const coverId = tags(opf, 'meta').find(m => m.getAttribute('name') === 'cover')?.getAttribute('content');
  const cover = [...items.values()].find(i => i.props.includes('cover-image')) || items.get(coverId);
  progress?.();                                   // text is ready; now keep a copy of the file
  book.textDone = Date.now();
  if (cover && zip.has(cover.path)) {
    await db.put('images', await thumbnail(new Blob([await zip.blob(cover.path)], { type: cover.type })), `${book.id}/${cover.path}`);
    book.cover = cover.path;
  }
  if (book.pictures.some(Boolean)) await db.put('images', file, `${book.id}/file`);

  book.toc = list.map(t => ({ title: t.title, anchor: t.anchor, ch: book.anchors[t.path + '#' + t.anchor] ?? book.files[t.path] }))
    .filter(t => t.ch !== undefined && t.title);
}

const MOBI_TYPES = ['mobi', 'azw', 'azw3'];

async function readMobi(book, file, progress) {
  const source = await openMobi(file);
  book.title = source.title || book.title;
  book.author = source.author || book.author;
  const pictures = new Map();
  const savePicture = async (index, load) => {
    if (!pictures.has(index)) {
      const blob = await load();
      const name = blob && `mobi/${index}.${blob.type.split('/')[1]}`;
      if (blob) await db.put('images', blob, `${book.id}/${name}`);
      pictures.set(index, name);
    }
    return pictures.get(index);
  };
  const toc = [];
  for (let i = 0; i < source.count; i++) {
    const section = await source.section(i, savePicture);
    if (section?.body) {
      const root = document.createElement('div');
      clean(section.body, root, `s${i}`);
      const first = book.lengths.length;
      await addChapters(book, root, `s${i}`, section.marks[0]?.title);
      // An entry is kept even when its section is only a heading or a page mark.
      for (const mark of section.marks) toc.push({ title: mark.title, anchor: mark.anchor, ch: book.anchors[`s${i}#${mark.anchor}`] ?? first });
    }
    progress?.(i + 1, source.count);
  }
  book.toc = toc.filter(t => t.ch < book.lengths.length).sort((a, b) => a.ch - b.ch);
  const cover = await source.cover();
  if (cover) {
    await db.put('images', await thumbnail(cover), `${book.id}/mobi/cover`);
    book.cover = 'mobi/cover';
  }
}

async function readPlain(book, file, isHtml) {
  const [a, b] = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const wide = a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff ? 'utf-16be' : '';
  const text = wide ? new TextDecoder(wide).decode(await file.arrayBuffer()) : await file.text();
  const root = document.createElement('div');
  if (isHtml) {
    clean(new DOMParser().parseFromString(text, 'text/html').body, root, 'book');
  } else {
    for (const block of text.split(/\r?\n\s*\r?\n/)) {
      if (!block.trim()) continue;
      const p = document.createElement('p');
      p.textContent = block.trim();
      root.append(p);
    }
  }
  await addChapters(book, root, 'book');
}

// A file picked from the phone is read through Android, where jumping around inside a big
// file can be very slow. So it is read once from start to end, and the work is done on that copy.
async function localCopy(file, progress) {
  if (file.path) return file;                         // already copied by the folder screens
  try {
    const reader = file.stream().getReader(), pieces = [];
    let chunks = [], waiting = 0, done = 0, shown = 0;
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      chunks.push(next.value);
      waiting += next.value.length;
      done += next.value.length;
      if (waiting >= 8 << 20) { pieces.push(new Blob(chunks)); chunks = []; waiting = 0; }   // keep memory low
      if (performance.now() - shown > 200) { shown = performance.now(); progress?.(done, file.size, 'copy'); }
    }
    if (done !== file.size) return file;
    return new File([...pieces, ...chunks], file.name);
  } catch (error) {
    note(`Could not copy the file first (${error?.name}: ${error?.message})`);
    return file;
  }
}

// One import at a time: two at once could undo each other.
let queue = Promise.resolve();
function inTurn(work) {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
}
export const importFile = (file, progress) => inTurn(async () => {
  const started = Date.now();
  const local = await localCopy(file, progress);
  return importOne(local, progress, Math.round((Date.now() - started) / 1000));
});
// Clearing up leftovers waits its turn too, so it never removes a book that is being added.
export const tidy = () => inTurn(db.sweep);

async function importOne(file, progress, copied) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (!['epub', 'txt', 'html', 'htm', 'pdf', ...MOBI_TYPES].includes(ext)) throw new Error('Only EPUB, MOBI, PDF, TXT and HTML files work.');
  if (!file.size) throw new Error('The file is empty.');
  // A large file is recognised by its size and both ends, so it never has to be read into memory whole.
  const sample = file.size <= WHOLE_HASH ? file
    : new Blob([String(file.size), file.slice(0, 1 << 20), file.slice(file.size - (1 << 20))]);
  const hash = await crypto.subtle.digest('SHA-256', await sample.arrayBuffer());
  const id = [...new Uint8Array(hash)].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
  const known = await db.get('books', id);
  if (known) {
    if (file.path && known.path !== file.path) await db.put('books', { ...known, path: file.path });
    return { duplicate: true, id };
  }

  const book = {
    id, title: file.name.replace(/\.[^.]+$/, ''), author: 'Unknown author', format: ext.toUpperCase(),
    size: file.size, added: Date.now(), lastRead: 0, percent: 0, finished: false, pos: { ch: 0, off: 0 },
    color: COLORS[parseInt(id[0], 16) % COLORS.length], lengths: [], pictures: [], files: {}, anchors: {}, toc: [], path: file.path,
  };
  const started = Date.now();
  try {
    if (ext === 'epub') await readEpub(book, file, progress);
    else if (ext === 'pdf') await readPdf(book, file);
    else if (MOBI_TYPES.includes(ext)) await readMobi(book, file, progress);
    else await readPlain(book, file, ext !== 'txt');
    if (!book.lengths.length && !book.pages) throw new Error('No readable text was found.');
    const textDone = book.textDone || Date.now();
    delete book.textDone;
    book.took = { copy: copied, text: Math.round((textDone - started) / 1000), file: Math.round((Date.now() - textDone) / 1000) };
    const used = restored(book);       // reading place from a backup, if there is one
    await db.put('books', book);       // written last, so a failed import never shows up
    used?.();
  } catch (error) {
    await db.discard(id);             // highlights and shelves restored from a backup stay
    throw error;
  }
  note(`Imported ${(file.size / 1048576).toFixed(0)} MB: copying ${copied} s, text ${book.took.text} s, saving the file ${book.took.file} s`);
  return { id, took: book.took };
}
