// Kindle-style books (.mobi, .azw, .azw3). The file format is read by mobi.js from foliate-js (MIT).
import { MOBI } from '../vendor/foliate/mobi.js';
import { unzlibSync } from '../vendor/foliate/fflate.js';
import { friendly } from './util.js';

const damaged = () => friendly('This MOBI file is damaged or not supported.');

// Checked first, so that a protected or unrelated file gets a clear message.
async function check(file) {
  const head = new DataView(await file.slice(0, 82).arrayBuffer());
  if (head.byteLength < 82 || new TextDecoder().decode(new Uint8Array(head.buffer, 60, 8)) !== 'BOOKMOBI') throw damaged();
  const first = head.getUint32(78);
  const record = new DataView(await file.slice(first, first + 16).arrayBuffer());
  if (record.byteLength < 16) throw damaged();
  if (record.getUint16(12) !== 0) throw friendly('This book is copy-protected (DRM).');
}

function imageType(buffer) {
  const b = new Uint8Array(buffer.slice(0, 4));
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49) return 'image/gif';
  return '';
}

const entries = (list = []) => list.flatMap(item => [item, ...entries(item.subitems)]);

// Returns the book's details and hands each section over as a normal HTML page.
export async function openMobi(file) {
  await check(file);
  let book;
  try {
    book = await new MOBI({ unzlib: unzlibSync }).open(file);
  } catch (error) {
    console.error(error);
    throw damaged();
  }
  // Newer files hold XHTML. If a part is not strictly correct, read it the forgiving way.
  const parser = new DOMParser();
  book.parser = {
    parseFromString(text, type) {
      const doc = parser.parseFromString(text, type);
      return type === 'application/xhtml+xml' && doc.getElementsByTagName('parsererror').length ? parser.parseFromString(text, 'text/html') : doc;
    },
  };
  const meta = book.metadata || book.mobi?.getMetadata() || {};
  const record = async index => {
    const data = await book.mobi.loadResource(index);
    const type = imageType(data);
    return type ? new Blob([data], { type }) : null;
  };

  // Where each contents entry points: which section, and which element in it.
  const targets = new Map();
  for (const item of entries(book.toc)) {
    const title = item.label?.trim();
    if (!title || !item.href) continue;
    try {
      const found = await book.resolveHref(item.href);
      if (found?.index >= 0) targets.set(found.index, [...(targets.get(found.index) || []), { title, anchor: found.anchor }]);
    } catch {}
  }

  return {
    title: meta.title?.trim(),
    author: [meta.author].flat().filter(Boolean).join(', ').trim(),
    count: book.sections.length,
    targets,
    async cover() {
      try {
        const found = await book.getCover?.();
        const type = found && imageType(await found.slice(0, 4).arrayBuffer());
        return type ? new Blob([found], { type }) : null;
      } catch { return null; }
    },
    // One section, with pictures and in-book links rewritten to plain names.
    async section(i, savePicture) {
      const part = book.sections[i];
      if (!part?.createDocument) return null;
      const doc = await part.createDocument();
      const marks = [];
      for (const [n, target] of (targets.get(i) || []).entries()) {
        let element;
        try { element = target.anchor?.(doc); } catch {}
        if (element?.nodeType === 1 && element !== doc.body) { element.id ||= `toc${i}-${n}`; marks.push({ title: target.title, anchor: element.id }); }
        else marks.push({ title: target.title, anchor: '' });
      }
      for (const img of [...doc.getElementsByTagName('*')].filter(e => /^(img|image)$/i.test(e.localName))) {
        const recindex = img.getAttribute('recindex');
        const embed = /kindle:embed:(\w+)/.exec(img.getAttribute('src') || img.getAttribute('xlink:href') || img.getAttribute('href') || '')?.[1];
        const index = recindex ? Number(recindex) - 1 : embed ? parseInt(embed, 32) - 1 : -1;
        img.removeAttribute('src');
        img.removeAttribute('xlink:href');
        img.removeAttribute('href');
        if (index < 0) continue;
        const name = await savePicture(index, () => record(index).catch(() => null));
        if (name) img.setAttribute('src', name);
      }
      for (const a of doc.querySelectorAll('a[filepos]')) {
        try {
          const { index } = book.resolveHref(`filepos:${a.getAttribute('filepos')}`);
          if (index >= 0) a.setAttribute('href', `s${index}#filepos${a.getAttribute('filepos')}`);
        } catch {}
      }
      return { body: doc.body || doc.getElementsByTagName('body')[0], marks };
    },
  };
}
