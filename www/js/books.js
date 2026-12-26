// Turns EPUB, TXT and HTML files into clean chapters.
import * as db from './db.js';
import { readPdf } from './pdf.js';

const PART_LIMIT = 40000;   // characters; bigger chapters are split so pages stay fast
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

function split(root) {
  if (root.textContent.length <= PART_LIMIT) return [root];
  // Unwrap single wrapper elements so there are real blocks to cut between.
  let source = root;
  while (source.children.length === 1 && source.firstElementChild.children.length) source = source.firstElementChild;
  const parts = [document.createElement('div')];
  let size = 0;
  for (const node of [...source.childNodes]) {
    const len = node.textContent.length;
    if (size && size + len > PART_LIMIT) { parts.push(document.createElement('div')); size = 0; }
    parts.at(-1).append(node);
    size += len;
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

async function readEpub(book, buffer, progress) {
  const zip = await window.JSZip.loadAsync(buffer).catch(() => { throw new Error('This EPUB file is damaged. Download it again.'); });
  const xml = async name => {
    const entry = zip.file(name);
    if (!entry) throw new Error('This EPUB is damaged: a part is missing.');
    return new DOMParser().parseFromString(await entry.async('string'), 'application/xml');
  };
  if (zip.file('META-INF/encryption.xml') && zip.file('META-INF/rights.xml')) throw new Error('This book is copy-protected (DRM).');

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
  if (nav && zip.file(nav.path)) {
    const doc = new DOMParser().parseFromString(await zip.file(nav.path).async('string'), 'text/html');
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
    const entry = zip.file(item.path);
    if (!entry) continue;
    const doc = new DOMParser().parseFromString(await entry.async('string'), 'text/html');
    const root = document.createElement('div');
    clean(doc.body, root, item.path);
    await addChapters(book, root, item.path, list.find(t => t.path === item.path)?.title);
    progress?.(n + 1, spine.length);
  }

  for (const item of items.values()) {
    if (!item.type?.startsWith('image/') || !zip.file(item.path)) continue;
    const bytes = await zip.file(item.path).async('arraybuffer');
    await db.put('images', new Blob([bytes], { type: item.type }), `${book.id}/${item.path}`);
  }

  const coverId = tags(opf, 'meta').find(m => m.getAttribute('name') === 'cover')?.getAttribute('content');
  const cover = [...items.values()].find(i => i.props.includes('cover-image')) || items.get(coverId);
  if (cover) book.cover = cover.path;

  book.toc = list.map(t => ({ title: t.title, anchor: t.anchor, ch: book.anchors[t.path + '#' + t.anchor] ?? book.files[t.path] }))
    .filter(t => t.ch !== undefined && t.title);
}

async function readPlain(book, buffer, isHtml) {
  const text = new TextDecoder().decode(buffer);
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
  const buffer = await file.arrayBuffer();
  const hash = await crypto.subtle.digest('SHA-256', buffer);
  const id = [...new Uint8Array(hash)].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
  if (await db.get('books', id)) return { duplicate: true, id };

  const book = {
    id, title: file.name.replace(/\.[^.]+$/, ''), author: 'Unknown author', format: ext.toUpperCase(),
    size: file.size, added: Date.now(), lastRead: 0, percent: 0, finished: false, pos: { ch: 0, off: 0 },
    color: COLORS[parseInt(id[0], 16) % COLORS.length], lengths: [], files: {}, anchors: {}, toc: [],
  };
  try {
    if (ext === 'epub') await readEpub(book, buffer, progress);
    else if (ext === 'pdf') await readPdf(book, file);
    else await readPlain(book, buffer, ext !== 'txt');
    if (!book.lengths.length && !book.pages) throw new Error('No readable text was found.');
    await db.put('books', book);       // written last, so a failed import never shows up
  } catch (error) {
    await db.deleteBook(id);
    throw error;
  }
  return { id };
}
