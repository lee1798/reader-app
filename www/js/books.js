// Turns EPUB, TXT and HTML files into clean chapters.
import * as db from './db.js';
import { readPdf } from './pdf.js';
import { openZip } from './zip.js';

const PART_LIMIT = 40000;   // characters; bigger chapters are split so pages stay fast
const PART_IMAGES = 12;     // and no more pictures than this are held at once
const WHOLE_HASH = 32 * 1024 * 1024;
const KEEP = new Set('p h1 h2 h3 h4 h5 h6 div section blockquote ul ol li em i strong b u s br hr sup sub span a img table tbody tr td th pre code figure figcaption'.split(' '));
const DROP = new Set('script style iframe object embed form input button video audio link meta title head noscript template'.split(' '));
const COLORS = ['#7a2e8e', '#e8588a', '#a05ab5', '#5e2a6e'];

const resolve = (base, href) => decodeURIComponent(new URL(href, 'http://z/' + base).pathname.slice(1));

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
  for (const part of split(root)) {
    const length = part.textContent.length;
    if (!length && !part.querySelector('img')) continue;
    const index = book.lengths.length;
    book.files[path] ??= index;
    part.querySelectorAll('[data-id]').forEach(el => { book.anchors[path + '#' + el.dataset.id] = index; });
    await db.put('chapters', { html: part.innerHTML, text: part.textContent, title }, `${book.id}/${index}`);
    book.lengths.push(length);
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

  for (const item of items.values()) {
    if (!item.type?.startsWith('image/') || !zip.has(item.path)) continue;
    const picture = await zip.blob(item.path);
    await db.put('images', new Blob([picture], { type: item.type }), `${book.id}/${item.path}`);
  }

  const coverId = tags(opf, 'meta').find(m => m.getAttribute('name') === 'cover')?.getAttribute('content');
  const cover = [...items.values()].find(i => i.props.includes('cover-image')) || items.get(coverId);
  if (cover) book.cover = cover.path;

  book.toc = list.map(t => ({ title: t.title, anchor: t.anchor, ch: book.anchors[t.path + '#' + t.anchor] ?? book.files[t.path] }))
    .filter(t => t.ch !== undefined && t.title);
}

async function readPlain(book, file, isHtml) {
  const text = await file.text();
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

export async function importFile(file, progress) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (!['epub', 'txt', 'html', 'htm', 'pdf'].includes(ext)) throw new Error('Only EPUB, PDF, TXT and HTML files work.');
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
    color: COLORS[parseInt(id[0], 16) % COLORS.length], lengths: [], files: {}, anchors: {}, toc: [], path: file.path,
  };
  try {
    if (ext === 'epub') await readEpub(book, file, progress);
    else if (ext === 'pdf') await readPdf(book, file);
    else await readPlain(book, file, ext !== 'txt');
    if (!book.lengths.length && !book.pages) throw new Error('No readable text was found.');
    await db.put('books', book);       // written last, so a failed import never shows up
  } catch (error) {
    await db.deleteBook(id);
    throw error;
  }
  return { id };
}
