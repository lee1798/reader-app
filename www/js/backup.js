// A backup holds what cannot be got back by importing a book again:
// reading places, bookmarks, highlights, saved words, shelves and settings.
import * as db from './db.js';
import { settings, saveSettings, today, friendly } from './util.js';

const waiting = () => { try { return JSON.parse(localStorage.getItem('liboo-restore') || '{}'); } catch { return {}; } };
const place = b => ({ id: b.id, title: b.title, author: b.author, pos: b.pos, percent: b.percent, finished: b.finished, lastRead: b.lastRead });

export async function backupText() {
  const books = (await db.all('books')).map(place);
  const absent = Object.values(waiting()).filter(w => !books.some(b => b.id === w.id));
  return JSON.stringify({
    app: 'liboo', version: 1, date: today(), books: [...books, ...absent],
    notes: await db.all('notes'), shelves: await db.all('shelves'),
    settings: { ...settings, key: '' },                   // the API key is never written out
  });
}

// Gives a newly imported book the place it had when the backup was made.
// Call the returned function once the book is saved; until then the place is kept.
export function restored(book) {
  const found = waiting()[book.id];
  if (!found) return;
  Object.assign(book, found);
  return () => {
    const list = waiting();
    delete list[book.id];
    localStorage.setItem('liboo-restore', JSON.stringify(list));
  };
}

// A backup is a file anyone could edit, so only values of the expected shape are accepted.
const text = v => typeof v === 'string';
const count = v => Number.isInteger(v) && v >= 0;
const plain = v => text(v) && /^[a-z0-9]{1,40}$/i.test(v);
function cleanNote(n) {
  if (!n || !plain(n.id) || !(plain(n.bookId)) || !text(n.text ?? '') || !/^\d{4}-\d\d-\d\d$/.test(n.date)) return false;
  if (n.color !== undefined && !/^#[0-9a-f]{6}$/i.test(n.color)) return false;
  if (n.type === 'word') return text(n.text) && text(n.ta);
  if (n.type !== 'bookmark' && n.type !== 'highlight') return false;
  if (n.page !== undefined) return count(n.page) && (n.rects === undefined || (Array.isArray(n.rects) && n.rects.every(r => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite))));
  return count(n.ch) && count(n.start) && (n.type === 'bookmark' || count(n.end));
}
function cleanBook(b) {
  if (!b || !plain(b.id) || !text(b.title) || !text(b.author) || !b.pos) return false;
  const pos = count(b.pos.page) ? { page: b.pos.page } : count(b.pos.ch) && count(b.pos.off ?? 0) ? { ch: b.pos.ch, off: b.pos.off ?? 0 } : null;
  if (!pos) return false;
  return { id: b.id, title: b.title, author: b.author, pos, percent: Math.max(0, Math.min(100, Math.round(b.percent) || 0)), finished: Boolean(b.finished), lastRead: Number(b.lastRead) || 0 };
}

export async function restoreBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch {}
  if (data?.app !== 'liboo' || !Array.isArray(data.books) || !Array.isArray(data.notes)) throw friendly('That is not a Liboo backup file.');

  const notes = data.notes.filter(cleanNote);
  for (const note of notes) await db.put('notes', note);

  const pending = waiting();
  for (const book of data.books.map(cleanBook).filter(Boolean)) {
    const here = await db.get('books', book.id);
    if (!here) pending[book.id] = book;
    else if (book.lastRead >= here.lastRead) await db.put('books', { ...here, ...book });   // never go back to an older place
  }
  localStorage.setItem('liboo-restore', JSON.stringify(pending));

  for (const s of Array.isArray(data.shelves) ? data.shelves : []) {
    if (!s || !plain(s.id) || !text(s.name) || !Array.isArray(s.books)) continue;
    const here = await db.get('shelves', s.id);
    const books = [...new Set([...(here?.books || []), ...s.books.filter(plain)])];
    await db.put('shelves', { ...here, id: s.id, name: s.name, books, folder: text(s.folder) ? s.folder : here?.folder });
  }
  for (const [name, value] of Object.entries(data.settings || {})) {
    if (name !== 'key' && name in settings && typeof value === typeof settings[name]) settings[name] = value;
  }
  saveSettings();
  return { notes: notes.length };
}
