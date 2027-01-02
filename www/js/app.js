// Library, shelves, book details, cards and account.
import * as db from './db.js';
import { importFile, tidy } from './books.js';
import { openReader, readingSettings, saveFile } from './reader.js';
import { backupText, restoreBackup } from './backup.js';
import { openPdf } from './pdf.js';
import { browse, scan, syncShelf, readFile, hasStorage } from './files.js';
import './i18n.js';
import { scanPage } from './scan.js';
import { snow, greeting, greeted, showAgain, cat } from './extras.js';
import { $, el, esc, on, screen, sheet, back, toast, settings, saveSettings, uid, today, icon, zoom, report } from './util.js';

const app = $('#app');
// Sharing needs the original file, so it is offered for books added by browsing or scanning the phone.
const canShare = book => Boolean(book.path && window.LibooNative?.shareFile);
const shareBook = book => { if (!window.LibooNative.shareFile(book.path)) toast('That file has moved or cannot be shared.'); };
const state = { tab: 'library', view: 'books', sort: 'lastRead', selected: null, query: '', covers: new Map() };
const SORTS = { lastRead: 'Last read', added: 'Date added', title: 'Title, A to Z', author: 'Author, A to Z', percent: 'Reading progress', size: 'File size' };

const TINTS = ['#7b2d8e', '#1f5c73', '#8a3b4f', '#3f6b45', '#8a5a1f', '#44498c'];
const tint = title => TINTS[[...title].reduce((sum, c) => (sum * 31 + c.codePointAt(0)) >>> 0, 7) % TINTS.length];
async function cover(book, size = '') {
  if (book.cover && !state.covers.has(book.id)) {
    const blob = await db.get('images', `${book.id}/${book.cover}`);
    state.covers.set(book.id, blob ? URL.createObjectURL(blob) : null);
  }
  const url = state.covers.get(book.id);
  return url ? `<img class="cover ${size}" src="${url}" alt="">` : `<span class="cover blank ${size}" style="background:${tint(book.title)}"><b>${esc(size ? book.title : [...book.title.trim()][0] || '')}</b></span>`;
}
const bar = book => `<span class="bar"><i style="width:${book.finished ? 100 : book.percent}%"></i></span>`;

async function bookRow(book) {
  const picked = state.selected?.has(book.id);
  return `<div class="bookrow ${picked ? 'active' : ''}"><button class="row" data-act="open" data-id="${book.id}">${state.selected ? `<span class="check">${picked ? '✓' : ''}</span>` : ''}${await cover(book)}
    <span class="grow"><span class="title">${esc(book.title)}</span><small>${esc(book.author)} · ${book.finished ? 'Finished' : book.percent + '%'}</small>${bar(book)}</span></button>
    ${state.selected ? '' : `<button class="ib flat" data-act="menu" data-id="${book.id}" aria-label="Options for ${esc(book.title)}">${icon('more')}</button>`}</div>`;
}

const sortBooks = books => books.sort((a, b) =>
  ['title', 'author'].includes(state.sort) ? a[state.sort].localeCompare(b[state.sort]) : b[state.sort] - a[state.sort] || b.added - a.added);

async function libraryPage() {
  const books = sortBooks(await db.all('books'));
  if (state.view === 'shelves') {
    const shelves = await db.all('shelves');
    return `<div class="between"><h1>Library</h1><button class="ib" data-act="newshelf" aria-label="New shelf">${icon('plus')}</button></div>${viewChips()}
      ${shelves.map(s => `<button class="card row" data-act="shelf" data-id="${s.id}"><span class="grow"><span class="title">${esc(s.name)}</span><small>${s.books.length} book${s.books.length === 1 ? '' : 's'}${s.folder ? ` · ${esc(s.folder)}` : ''}</small></span>›</button>`).join('') || '<p class="sm">No shelves yet. Tap + to create one.</p>'}`;
  }
  const last = [...books].filter(b => b.lastRead).sort((a, b) => b.lastRead - a.lastRead)[0];
  const rows = await Promise.all(books.map(bookRow));
  const recent = books.filter(b => b.lastRead && (b.percent > 0 || b.finished) && b !== last).sort((a, b) => b.lastRead - a.lastRead).slice(0, 4);
  const tiles = await Promise.all(recent.map(async b => `<button class="tile" data-act="open" data-id="${b.id}">${await cover(b, 'tilecover')}<span class="title">${esc(b.title)}</span>${bar(b)}</button>`));
  return `${state.selected
    ? `<div class="between"><button class="ib" data-act="unselect" aria-label="Stop selecting">${icon('close')}</button><h1>${state.selected.size} selected</h1><button class="link" data-act="selectall">All</button></div>`
    : `<div class="between"><h1>Library</h1><span class="chips"><button class="ib" data-act="sort" aria-label="Sort">${icon('sort')}</button><button class="ib" data-act="find" aria-label="Search">${icon('search')}</button></span></div>${viewChips()}`}
    ${state.selected ? '' : greeting()}
    ${!state.selected && last ? `<button class="card row now" data-act="open" data-id="${last.id}">${await cover(last, 'nowcover')}<span class="grow"><small>CONTINUE READING</small><span class="title big">${esc(last.title)}</span><small>${esc(last.author)}</small>${bar(last)}<small>${last.finished ? 'Finished' : last.percent + '%'}</small><span class="go">Read ›</span></span></button>` : ''}
    ${!state.selected && tiles.length ? `<b>Recently read</b><div class="tiles">${tiles.join('')}</div>` : ''}
    ${books.length ? `<div class="between"><b>All books · ${books.length}</b>${state.selected ? '' : '<button class="link" data-act="select">Select</button>'}</div>${rows.join('')}`
      : '<div class="empty"><h2>No books yet</h2><p>Add an EPUB, MOBI, PDF, TXT or HTML file from your phone.</p><button class="btn pri" data-act="add">Add a book</button></div>'}
    ${state.selected ? '<div class="actionbar"><button class="btn" data-act="toshelf">Add to shelf</button><button class="btn red" data-act="removeselected">Delete</button></div>' : `<button class="fab" data-act="add" aria-label="Add a book">${icon('plus')}</button>`}`;
}
const viewChips = () => `<div class="chips">${['books', 'shelves'].map(v => `<button class="chip ${state.view === v ? 'active' : ''}" data-act="view" data-v="${v}">${v === 'books' ? 'Books' : 'Shelves'}</button>`).join('')}</div>`;

async function cardsPage() {
  const words = (await db.all('notes')).filter(n => n.type === 'word');
  return `<div class="between"><h1>Cards</h1>${words.length ? '<button class="chip active" data-act="practise">Practise</button>' : ''}</div><p class="sm">${words.length} saved ${words.length === 1 ? 'word' : 'words'}</p>
    ${words.length ? `<div class="card words">${words.map(w => `<div class="between word"><span class="grow"><span class="title">${esc(w.text)}</span><small>${esc(w.bookTitle)}</small></span><span class="ta sm2">${esc(w.ta)}</span><button class="ib flat" data-act="dropword" data-id="${w.id}" aria-label="Delete ${esc(w.text)}">${icon('close')}</button></div>`).join('')}</div>`
      : '<div class="empty"><h2>No words yet</h2><p>Select a word while reading, tap Translate, then save it here.</p></div>'}`;
}

// Shows the saved words one at a time, in a random order, with the meaning hidden.
async function practise() {
  const words = (await db.all('notes')).filter(n => n.type === 'word').sort(() => Math.random() - .5);
  if (!words.length) return;
  let at = 0, shown = false;
  const node = screen('');
  const draw = () => {
    const w = words[at];
    node.innerHTML = `<div class="head"><button class="ib" data-act="close" aria-label="Back">${icon('back')}</button><h1>${at + 1} of ${words.length}</h1></div>
      <div class="body"><button class="card flash" data-act="flip"><span class="title big">${esc(w.text)}</span>${shown ? `<span class="ta">${esc(w.ta)}</span><span>${esc(w.meaning)}</span>` : '<small>Tap to see the meaning</small>'}</button>
      <button class="btn pri" data-act="next">${at === words.length - 1 ? 'Finish' : 'Next word'}</button></div>`;
  };
  on(node, { close: back, flip() { shown = !shown; draw(); }, next() { if (at === words.length - 1) return back(); at++; shown = false; draw(); } });
  draw();
}

function accountPage() {
  return `<h1>Account</h1><div class="card row"><span class="avatar">${icon('account')}</span><span><b>Using Liboo without an account</b><small>Your books and words stay on this phone.</small></span></div>
    <h2 class="group">Translation</h2>
    <label>Gemini API key<input class="field" type="password" data-setting="key" value="${esc(settings.key)}" autocomplete="off"></label>
    <p class="sm">The key is saved only on this phone. Text you translate and pages you scan are sent to Google.</p>
    <details class="advanced"><summary>Advanced</summary><label>Gemini model<input class="field" data-setting="model" value="${esc(settings.model)}" autocomplete="off"></label></details>
    <h2 class="group">Reading</h2>
    <button class="btn" data-act="look">Reading settings</button>
    <b>App language</b><div class="chips">${[['en', 'English'], ['ta', 'தமிழ்']].map(([v, l]) => `<button class="chip ${settings.lang === v ? 'active' : ''}" data-act="lang" data-v="${v}">${l}</button>`).join('')}</div>
    <h2 class="group">Your data</h2><p class="sm">Save a copy of your reading places, bookmarks, highlights and words. Keep it safe: deleting the app deletes them.</p>
    <button class="btn pri" data-act="backup">Save a backup</button>
    <label class="btn">Restore a backup<input type="file" id="restore" accept=".txt,.json,text/plain" hidden></label>
    ${localStorage.getItem('liboo-errors') ? '<button class="btn" data-act="errors">Copy the error report</button>' : ''}
    <h2 class="group">Extras</h2>
    <button class="btn" data-act="wishes">Holiday wishes: ${settings.wishes === 'off' ? 'Off' : 'On'}</button>
    <button class="btn" data-act="cat">Pet the cat</button>
    <button class="btn" data-act="snow">Holiday snow: ${settings.snow === 'off' ? 'Off' : 'On'}</button>`;
}

let drawing = 0;
async function render() {
  const mine = ++drawing;
  const html = await ({ library: libraryPage, cards: cardsPage, account: accountPage })[state.tab]();
  if (mine !== drawing) return;            // a newer drawing is on its way
  app.dataset.theme = settings.theme;
  document.body.dataset.theme = settings.theme;
  app.innerHTML = `<main>${html}</main><nav class="tabbar">${[['library', 'Library'], ['cards', 'Cards'], ['scan', 'Scan'], ['account', 'Account']]
    .map(([id, label]) => `<button class="${state.tab === id ? 'active' : ''}" data-act="${id === 'scan' ? 'scanpage' : 'tab'}" data-t="${id}">${icon(id)}<span>${label}</span></button>`).join('')}</nav>`;
}

let opening = false;                       // one book at a time, however often it is tapped
async function read(id) {
  if (opening || $('.reader, .pdf')) return;
  opening = true;
  const done = () => { opening = false; setTimeout(render, 50); };
  try {
    const book = await db.get('books', id);
    if (!book) { toast('That book is no longer in your library.'); return render(); }
    if (book.format === 'PDF') await openPdf(book, done);
    else await openReader(id, done);
  } finally {
    opening = false;
  }
}

function addSheet() {
  sheet(`<h2>Add a book</h2><p class="sm">EPUB, MOBI, PDF, TXT or HTML files. You can pick several.</p><button class="btn pri" data-act="pick">Choose files</button><button class="btn" data-act="camera">${icon('camera')} Scan a printed page</button>
    ${hasStorage() ? '<button class="btn" data-act="files">Browse phone folders</button><button class="btn" data-act="scanphone">Scan the whole phone</button>' : ''}`, {
    async pick() { await back(); $('#file').click(); },
    async camera() { await back(); scanPage(); },
    async files() { await back(); browse(importPicked); },
    async scanphone() { await back(); scan(importPicked); },
  });
}

// Imports a list of files (or file-manager entries) and shows what happened to each one.
async function importAll(items, load = async f => f) {
  if (!items.length) return;
  const busy = el('<div class="busy" role="status"><div class="spinner"></div><p></p></div>');
  document.body.append(busy);
  const results = [];
  for (const [i, item] of items.entries()) {
    const label = `Importing ${i + 1} of ${items.length}: ${item.name}`;
    $('p', busy).textContent = label;
    try {
      const done = await importFile(await load(item), (n, total, stage) => {
        $('p', busy).textContent = stage === 'copy' ? `${label} (copying ${Math.round(n / total * 100)}%)`
          : total ? `${label} (${Math.round(n / total * 95)}%)` : `${label} (saving…)`;
      });
      results.push([item.name, done.duplicate ? 'Already in your library' : 'Added']);
    } catch (error) {
      console.error(error);
      const unclear = ['TypeError', 'RangeError', 'SyntaxError'].includes(error.name) || !error.message;
      results.push([item.name, error.name === 'QuotaExceededError' ? 'Not enough storage on this phone' : unclear ? 'This file could not be read. It may be damaged.' : error.message]);
    }
  }
  busy.remove();
  await render();
  sheet(`<h2>Import finished</h2>${results.map(([name, result]) => `<p><b>${esc(name)}</b><br><small>${esc(result)}</small></p>`).join('')}<button class="btn pri" data-act="ok">Done</button>`, { ok: back });
}

$('#file').addEventListener('change', e => {
  const files = [...e.target.files];
  e.target.value = '';
  importAll(files);
});

const importPicked = files => importAll(files, readFile);

addEventListener('liboo-addkey', async () => {
  state.tab = 'account';
  state.selected = null;
  await render();
  $('[data-setting=key]')?.focus();
});

function confirmDelete(ids) {
  sheet(`<h2>Delete ${ids.length === 1 ? 'this book' : ids.length + ' books'}?</h2><p>Its bookmarks and highlights go too. Saved words stay in Cards. The original file on your phone stays.</p><button class="btn red" data-act="yes">Delete</button>`, {
    async yes() {
      for (const id of ids) await db.deleteBook(id);
      state.selected = null;
      await back();
      render();
    },
  });
}

async function shelfPicker(ids) {
  const shelves = await db.all('shelves');
  const node = sheet(`<h2>Add to shelf</h2>${shelves.map(s => `<button class="row" data-act="put" data-id="${s.id}">${esc(s.name)}</button>`).join('')}
    <input class="field" placeholder="New shelf name" aria-label="New shelf name"><button class="btn pri" data-act="create">Create and add</button>`, {
    put: b => add(shelves.find(s => s.id === b.dataset.id)),
    create() { const name = $('input', node).value.trim(); if (name) add({ id: uid(), name, books: [] }); },
  });
  async function add(shelf) {
    shelf.books = [...new Set([...shelf.books, ...ids])];
    await db.put('shelves', shelf);
    state.selected = null;
    await back();
    toast(`Added to ${shelf.name}`);
    render();
  }
}

async function details(id) {
  const b = await db.get('books', id);
  if (!b) return render();
  const node = screen(`<div class="head"><button class="ib" data-act="close" aria-label="Back">${icon('back')}</button><h1>Book details</h1></div><div class="body center">
    <button class="coverbtn" data-act="fullcover" aria-label="View full cover">${await cover(b, 'huge')}</button>
    <label>Title<input class="field" data-f="title" value="${esc(b.title)}"></label><label>Author<input class="field" data-f="author" value="${esc(b.author)}"></label>
    <p class="sm">${b.format} · ${(b.size / 1048576).toFixed(1)} MB · ${b.percent}% read</p>
    <button class="btn pri" data-act="save">Save changes</button><button class="btn" data-act="finish">${b.finished ? 'Mark as not finished' : 'Mark as finished'}</button><button class="btn red" data-act="delete">Delete</button></div>`);
  on(node, {
    close: back,
    fullcover() { const img = $('img.huge', node); if (img) zoom(img.src, `Cover of ${b.title}`); },
    async save() {
      node.querySelectorAll('[data-f]').forEach(i => { b[i.dataset.f] = i.value.trim() || b[i.dataset.f]; });
      await db.put('books', b);
      await back();
      render();
    },
    async finish() { b.finished = !b.finished; await db.put('books', b); await back(); render(); },
    async delete() { await back(); confirmDelete([id]); },
  });
}

async function shelfScreen(id) {
  const shelf = await db.get('shelves', id);
  if (!shelf) return render();
  const node = screen('');
  const draw = async () => {
    const books = (await db.all('books')).filter(b => shelf.books.includes(b.id));
    const rows = await Promise.all(books.map(async b => `<div class="bookrow"><button class="row" data-act="open" data-id="${b.id}">${await cover(b)}<span class="grow title">${esc(b.title)}</span></button><button class="link" data-act="take" data-id="${b.id}">Remove</button></div>`));
    node.innerHTML = `<div class="head"><button class="ib" data-act="close" aria-label="Back">${icon('back')}</button><h1>${esc(shelf.name)}</h1></div><div class="body">${rows.join('') || '<p class="sm">This shelf is empty. Add books from their ⋮ menu.</p>'}
      <label>Shelf name<input class="field" value="${esc(shelf.name)}"></label><button class="btn" data-act="rename">Rename</button><button class="btn red" data-act="drop">Delete shelf (books stay)</button></div>`;
  };
  on(node, {
    close: back,
    open: b => read(b.dataset.id),
    async take(b) { shelf.books = shelf.books.filter(x => x !== b.dataset.id); await db.put('shelves', shelf); draw(); render(); },
    async rename() { shelf.name = $('input', node).value.trim() || shelf.name; await db.put('shelves', shelf); draw(); render(); },
    async drop() { await db.del('shelves', shelf.id); await back(); render(); },
  });
  await draw();
  if (await syncShelf(shelf, importFile)) { draw(); render(); }
}

on(app, {
  tab(b) { state.tab = b.dataset.t; state.selected = null; render(); },
  view(b) { state.view = b.dataset.v; render(); },
  add: addSheet,
  open(b) {
    if (!state.selected) return read(b.dataset.id);
    state.selected.has(b.dataset.id) ? state.selected.delete(b.dataset.id) : state.selected.add(b.dataset.id);
    render();
  },
  select() { state.selected = new Set(); render(); },
  unselect() { state.selected = null; render(); },
  async selectall() { state.selected = new Set((await db.all('books')).map(x => x.id)); render(); },
  removeselected() { if (state.selected.size) confirmDelete([...state.selected]); },
  toshelf() { if (state.selected.size) shelfPicker([...state.selected]); },
  async menu(b) {
    const book = await db.get('books', b.dataset.id);
    if (!book) return render();
    const row = (act, pic, label, extra = '') => `<button class="row ${extra}" data-act="${act}">${icon(pic)}<span>${label}</span></button>`;
    sheet(`<div class="row">${await cover(book)}<span class="grow"><span class="title big">${esc(book.title)}</span><small>${esc(book.author)} · ${book.percent}%</small></span></div>
      ${row('info', 'info', 'Book details')}${row('shelve', 'shelf', 'Add to shelf')}${row('finish', 'check', book.finished ? 'Mark as not finished' : 'Mark as finished')}${canShare(book) ? row('send', 'share', 'Share book file') : ''}${row('remove', 'trash', 'Delete', 'red')}`, {
      async finish() { book.finished = !book.finished; await db.put('books', book); await back(); render(); },
      async info() { await back(); details(book.id); },
      async send() { await back(); shareBook(book); },
      shelve: () => shelfPicker([book.id]),
      remove: () => confirmDelete([book.id]),
    });
  },
  sort() {
    sheet(`<h2>Sort books by</h2>${Object.entries(SORTS).map(([k, v]) => `<button class="row ${state.sort === k ? 'active' : ''}" data-act="by" data-k="${k}">${v}</button>`).join('')}`, {
      async by(x) { state.sort = x.dataset.k; await back(); render(); },
    });
  },
  async find() {
    const node = screen(`<div class="head"><button class="ib" data-act="close" aria-label="Back">${icon('back')}</button><input class="field grow" type="search" placeholder="Title or author" aria-label="Search library"></div><div class="body"></div>`);
    const books = await db.all('books'), input = $('input', node);
    input.oninput = () => {
      const q = input.value.trim().toLowerCase();
      $('.body', node).innerHTML = q ? books.filter(x => `${x.title} ${x.author}`.toLowerCase().includes(q)).map(x => `<button class="row" data-act="open" data-id="${x.id}"><span class="grow"><span class="title">${esc(x.title)}</span><small>${esc(x.author)}</small></span></button>`).join('') || '<p class="sm">No matches.</p>' : '';
    };
    input.focus();
    on(node, { close: back, async open(x) { await back(); read(x.dataset.id); } });
  },
  newshelf() {
    const node = sheet(`<h2>New shelf</h2><input class="field" aria-label="Shelf name" placeholder="Name"><button class="btn pri" data-act="create">Create</button>
      ${hasStorage() ? '<button class="btn" data-act="linked">Create from a phone folder</button>' : ''}`, {
      async linked() {
        const typed = $('input', node).value.trim();
        await back();
        browse(async folder => {
          const shelf = { id: uid(), name: typed || folder.split('/').pop(), books: [], folder };
          await db.put('shelves', shelf);
          toast('Adding books from the folder…');
          const added = await syncShelf(shelf, importFile);
          toast(`${added} books added to ${shelf.name}.`);
          render();
        }, { pickFolder: true });
      },
      async create() {
        const name = $('input', node).value.trim();
        if (!name) return;
        await db.put('shelves', { id: uid(), name, books: [] });
        await back();
        render();
      },
    });
  },
  shelf: b => shelfScreen(b.dataset.id),
  practise,
  scanpage: scanPage,
  async dropword(b) { await db.del('notes', b.dataset.id); render(); },
  look: () => readingSettings(render),
  cat,
  async backup() { saveFile(`Liboo backup ${today()}`, await backupText()); },
  async errors() {
    const text = JSON.parse(localStorage.getItem('liboo-errors') || '[]').join('\n\n');
    try { await navigator.clipboard.writeText(text); toast('Copied. Paste it into the chat.'); }
    catch { saveFile('Liboo error report', text); }
  },
  lang(b) { settings.lang = b.dataset.v; saveSettings(); location.reload(); },
  greeted() { greeted(); render(); },
  wishes() { settings.wishes = settings.wishes === 'off' ? 'on' : 'off'; if (settings.wishes === 'on') showAgain(); saveSettings(); render(); },
  snow() { settings.snow = settings.snow === 'off' ? 'on' : 'off'; saveSettings(); snow(); render(); },
});

app.addEventListener('change', async e => {
  if (e.target.id === 'restore' && e.target.files[0]) {
    try {
      const found = await restoreBackup(e.target.files[0]);
      toast(`Restored ${found.notes} notes. Books not added yet get their place when you import them.`);
    } catch (error) {
      report(error);
    }
    return render();
  }
  const key = e.target.dataset.setting;
  if (key) { settings[key] = e.target.value.trim(); saveSettings(); }
});

snow();
// Tapping the home screen widget opens the book read last.
async function openLast() {
  if (document.querySelector('.reader, .pdf')) return;
  const last = (await db.all('books')).filter(b => b.lastRead).sort((a, b) => b.lastRead - a.lastRead)[0];
  if (last) read(last.id);
}
window.libooOpen = openLast;
if (window.LibooNative?.takeWidgetOpen?.()) openLast();

navigator.storage?.persist?.().catch(() => {});        // ask the phone not to clear the books when space is low
// The library is shown first; clearing up after interrupted imports can wait.
// If Android restarted the app while a book was open, go back to it first. The note is cleared
// before opening, so a book that cannot open is not tried again and again.
document.body.dataset.theme = settings.theme;
const wasOpen = localStorage.getItem('liboo-open');
localStorage.removeItem('liboo-open');
Promise.all([wasOpen && read(wasOpen), render()]).then(() => {
  setTimeout(() => tidy().catch(console.error), 3000);
}).catch(error => { app.textContent = 'Liboo could not open its storage. Close the app and open it again. (' + error.message + ')'; });
