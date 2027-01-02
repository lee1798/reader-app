// Book layout: justified lines with hyphens. Soft hyphens are put into the words on screen, so a long word
// can break at the end of a line and show a "-". They are invisible elsewhere, and positions in the book
// are always counted without them.
import createHyphenator from '../vendor/hyphen/hyphen.js';
import english from '../vendor/hyphen/en-us.js';
import tamil from '../vendor/hyphen/ta.js';

export const SHY = '\u00AD';
export const plain = text => (text.includes(SHY) ? text.replaceAll(SHY, '') : text);

// Where the k-th real letter sits in a string that may hold soft hyphens.
export function inDom(data, k) {
  let i = 0;
  for (let seen = 0; i < data.length; i++) {
    if (data[i] === SHY) continue;
    if (seen++ === k) break;
  }
  return i;
}

const options = { minWordLength: 5 };
let en, ta;
export function hyphenate(box) {
  en ||= createHyphenator(english, options);
  ta ||= createHyphenator(tamil, options);
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.parentElement?.closest('h1,h2,h3,h4,h5,h6,pre,code')) continue;
    let text = node.data;
    if (/[A-Za-z]{5}/.test(text)) text = en(text);
    if (/[\u0B80-\u0BFF]{5}/.test(text)) text = ta(text);
    if (text !== node.data) node.data = text;
  }
}
