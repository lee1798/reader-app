// Small promise wrapper around IndexedDB.
// Chapters and images are stored one by one, so a huge book is never held in memory at once.
let handle;

export function open() {
  return handle ||= new Promise((resolve, reject) => {
    const req = indexedDB.open('liboo', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('books', { keyPath: 'id' });
      db.createObjectStore('chapters');
      db.createObjectStore('images');
      db.createObjectStore('notes', { keyPath: 'id' }).createIndex('book', 'bookId');
      db.createObjectStore('shelves', { keyPath: 'id' });
      db.createObjectStore('fonts', { keyPath: 'name' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = db.onversionchange = () => { db.close(); handle = null; };   // open it again next time
      resolve(db);
    };
    req.onerror = () => { handle = null; reject(req.error); };
  });
}

async function run(store, mode, work) {
  let db = await open(), tx;
  try {
    tx = db.transaction(store, mode);
  } catch (error) {                         // Android can close the storage while the app sleeps
    if (error.name !== 'InvalidStateError') throw error;
    handle = null;
    db = await open();
    tx = db.transaction(store, mode);
  }
  return new Promise((resolve, reject) => {
    const req = work(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const get = (store, key) => run(store, 'readonly', s => s.get(key));
export const all = store => run(store, 'readonly', s => s.getAll());
export const put = (store, value, key) => run(store, 'readwrite', s => s.put(value, key));
export const del = (store, key) => run(store, 'readwrite', s => s.delete(key));
// Many records in one go, which is much quicker than one at a time.
export const putMany = (store, entries) => run(store, 'readwrite', s => { for (const [key, value] of entries) s.put(value, key); });

// Removes what an interrupted import left behind: pages and files that belong to no book.
export async function sweep() {
  const books = new Set(await run('books', 'readonly', s => s.getAllKeys()));
  for (const store of ['chapters', 'images']) {
    // Look at one key of each book and skip over the rest, so big books cost no more than small ones.
    for (let after = '', key; (key = await run(store, 'readonly', s => s.getKey(IDBKeyRange.lowerBound(after, true)))) !== undefined;) {
      const id = String(key).split('/')[0];
      if (!books.has(id)) await del(store, IDBKeyRange.bound(id + '/', id + '/\uffff'));
      after = id + '/\uffff';
    }
  }
}

export const notesOf = bookId => run('notes', 'readonly', s => s.index('book').getAll(bookId));

// Some phones fail to hand back a part of a large book for a little while (the part is not lost).
// So keep asking, with longer pauses and a fresh connection, for as long as the page is still wanted.
const pauses = [150, 300, 600, 1200, 2000, 3000, 4000, ...Array(16).fill(5000)];   // about a minute and a half in all
export async function readPart(key, wanted = () => true) {
  let reason = 'not returned';
  for (let attempt = 0; ; attempt++) {
    try {
      const data = await get('chapters', key);
      if (data) return { data, attempt, reason };
    } catch (error) {
      reason = `${error?.name}: ${error?.message}`;
    }
    if (attempt >= pauses.length || !wanted()) return { data: null, attempt, reason };
    await new Promise(done => setTimeout(done, pauses[attempt]));
    if (attempt % 3 === 2) reopen();
  }
}
function reopen() {
  const old = handle;
  handle = null;
  old?.then(db => db.close()).catch(() => {});
}

// Every chapter and image key starts with the book id.
// This removes only what an import writes, so it is safe to use when an import fails.
export async function discard(id) {
  const range = IDBKeyRange.bound(id + '/', id + '/\uffff');
  await del('chapters', range);
  await del('images', range);
}

export async function deleteBook(id) {
  await discard(id);
  // Saved words are kept: they are the reader's own cards, not part of the book.
  for (const n of await notesOf(id)) if (n.type !== 'word') await del('notes', n.id);
  for (const s of await all('shelves')) {
    if (s.books.includes(id)) await put('shelves', { ...s, books: s.books.filter(b => b !== id) });
  }
  await del('books', id);
}
