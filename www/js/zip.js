// Reads an EPUB (a ZIP file) one part at a time, so a very large book is never loaded into memory whole.
const LIMIT = 80 * 1024 * 1024;   // largest single part; protects against files built to fill the memory

const view = async blob => new DataView(await blob.arrayBuffer());

async function unpack(blob) {
  const reader = blob.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), chunks = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return new Blob(chunks);
    if ((size += value.length) > LIMIT) { reader.cancel(); throw new Error('A part of this book is too large to open.'); }
    chunks.push(value);
  }
}

export async function openZip(file) {
  const damaged = () => new Error('This EPUB file is damaged. Download it again.');
  const from = Math.max(0, file.size - 65557), tail = await view(file.slice(from));
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw damaged();
  const length = tail.getUint32(end + 12, true), start = tail.getUint32(end + 16, true);
  if (start + length > file.size) throw damaged();
  const list = await view(file.slice(start, start + length)), entries = new Map(), text = new TextDecoder();
  for (let at = 0; at + 46 <= list.byteLength && list.getUint32(at, true) === 0x02014b50;) {
    const nameLength = list.getUint16(at + 28, true);
    const name = text.decode(new Uint8Array(list.buffer, at + 46, nameLength));
    entries.set(name, { method: list.getUint16(at + 10, true), size: list.getUint32(at + 20, true), offset: list.getUint32(at + 42, true) });
    at += 46 + nameLength + list.getUint16(at + 30, true) + list.getUint16(at + 32, true);
  }

  async function read({ method, size, offset }) {
    const header = await view(file.slice(offset, offset + 30));
    if (header.byteLength < 30 || header.getUint32(0, true) !== 0x04034b50) throw damaged();
    const data = offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
    const part = file.slice(data, data + size);
    if (method === 0) return part;
    if (method === 8) return unpack(part).catch(error => { throw error.message.includes('too large') ? error : damaged(); });
    throw damaged();
  }

  return {
    has: name => entries.has(name),
    blob: async name => read(entries.get(name)),
    text: async name => (await read(entries.get(name))).text(),
  };
}
