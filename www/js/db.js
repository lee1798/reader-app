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
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(store, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = work(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const get = (store, key) => run(store, 'readonly', s => s.get(key));
export const all = store => run(store, 'readonly', s => s.getAll());
export const put = (store, value, key) => run(store, 'readwrite', s => s.put(value, key));
export const del = (store, key) => run(store, 'readwrite', s => s.delete(key));
export const notesOf = bookId => run('notes', 'readonly', s => s.index('book').getAll(bookId));

// Every chapter and image key starts with the book id.
export async function deleteBook(id) {
  const range = IDBKeyRange.bound(id + '/', id + '/\uffff');
  await del('chapters', range);
  await del('images', range);
  for (const n of await notesOf(id)) await del('notes', n.id);
  for (const s of await all('shelves')) {
    if (s.books.includes(id)) await put('shelves', { ...s, books: s.books.filter(b => b !== id) });
  }
  await del('books', id);
}
