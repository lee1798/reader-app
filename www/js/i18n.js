// App language. English text in the screens is swapped for Tamil or Sinhala as it appears.
// Book text, titles and notes are never touched.
import { settings } from './util.js';

// English: [Tamil, Sinhala]
const WORDS = {
  'Library': ['நூலகம்', 'පුස්තකාලය'], 'Cards': ['சொல் அட்டைகள்', 'වචන කාඩ්'], 'Account': ['கணக்கு', 'ගිණුම'],
  'Books': ['புத்தகங்கள்', 'පොත්'], 'Shelves': ['அடுக்குகள்', 'රාක්ක'], 'Select': ['தேர்வு செய்', 'තෝරන්න'], 'Select all': ['எல்லாம் தேர்வு செய்', 'සියල්ල තෝරන්න'],
  'CONTINUE READING': ['தொடர்ந்து வாசிக்க', 'කියවීම දිගටම'], 'Recently read': ['சமீபத்தில் வாசித்தவை', 'මෑතකදී කියවූ'],
  'No books yet': ['இன்னும் புத்தகங்கள் இல்லை', 'තවම පොත් නැත'], 'Add a book': ['புத்தகம் சேர்', 'පොතක් එක් කරන්න'], 'Choose files': ['கோப்புகளைத் தேர்வு செய்', 'ගොනු තෝරන්න'],
  'Browse phone folders': ['போன் folders-ஐப் பார்', 'දුරකථන ෆෝල්ඩර බලන්න'], 'Scan the whole phone': ['போன் முழுவதும் தேடு', 'මුළු දුරකථනයම සොයන්න'],
  'Browse files': ['கோப்புகளைப் பார்', 'ගොනු බලන්න'], 'Import finished': ['சேர்த்தாகிவிட்டது', 'එක් කිරීම අවසන්'], 'Done': ['முடிந்தது', 'හරි'], 'Added': ['சேர்க்கப்பட்டது', 'එක් කළා'],
  'Already in your library': ['ஏற்கனவே நூலகத்தில் உள்ளது', 'දැනටමත් පුස්තකාලයේ ඇත'],
  'Book details': ['புத்தக விவரங்கள்', 'පොත් විස්තර'], 'Title': ['தலைப்பு', 'මාතෘකාව'], 'Author': ['எழுத்தாளர்', 'කර්තෘ'], 'Save': ['சேமி', 'සුරකින්න'], 'Save changes': ['மாற்றங்களைச் சேமி', 'වෙනස්කම් සුරකින්න'],
  'Delete': ['நீக்கு', 'මකන්න'], 'Remove': ['அகற்று', 'ඉවත් කරන්න'], 'Rename': ['பெயர் மாற்று', 'නම වෙනස් කරන්න'], 'Add to shelf': ['அடுக்கில் சேர்', 'රාක්කයට එක් කරන්න'],
  'Mark as finished': ['வாசித்து முடித்ததாகக் குறி', 'කියවා අවසන් ලෙස සලකුණු කරන්න'], 'Sort books by': ['வரிசைப்படுத்து', 'පොත් පෙළගස්වන්න'],
  'Last read': ['கடைசியாக வாசித்தவை', 'අවසන් වරට කියවූ'], 'Date added': ['சேர்த்த திகதி', 'එක් කළ දිනය'], 'New shelf': ['புதிய அடுக்கு', 'නව රාක්කයක්'], 'Create': ['உருவாக்கு', 'සාදන්න'],
  'Contents': ['பொருளடக்கம்', 'පටුන'], 'Search': ['தேடு', 'සොයන්න'], 'Notes': ['குறிப்புகள்', 'සටහන්'], 'Settings': ['அமைப்புகள்', 'සැකසුම්'], 'Reading settings': ['வாசிப்பு அமைப்புகள்', 'කියවීමේ සැකසුම්'],
  'Bookmarks': ['புக்மார்க்குகள்', 'පිටු සලකුණු'], 'Highlights': ['Highlight செய்தவை', 'උද්දීපන'], 'Highlight': ['Highlight', 'උද්දීපනය'], 'Translate': ['மொழிபெயர்', 'පරිවර්තනය'], 'Copy': ['Copy', 'පිටපත් කරන්න'], 'Share': ['பகிர்', 'බෙදාගන්න'],
  'Size': ['எழுத்தளவு', 'අකුරු ප්‍රමාණය'], 'Line spacing': ['வரி இடைவெளி', 'පේළි පරතරය'], 'Margins': ['ஓரங்கள்', 'මායිම්'], 'Brightness': ['வெளிச்சம்', 'දීප්තිය'], 'Left': ['இடது', 'වම'], 'Justify': ['இருபக்கச் சீர்', 'දෙපස සමාන'],
  'Page turn': ['பக்கம் திருப்பும் முறை', 'පිටු පෙරළීම'], 'Orientation': ['திரைத் திசை', 'තිර දිශාව'], 'On': ['On', 'සක්‍රීයයි'], 'Off': ['Off', 'අක්‍රීයයි'], 'Got it': ['புரிந்தது', 'තේරුණා'], 'How to read': ['எப்படி வாசிப்பது', 'කියවන ආකාරය'],
  'Text': ['எழுத்து', 'අකුරු'], 'Layout': ['அமைப்பு', 'පිරිසැලසුම'], 'Controls': ['கட்டுப்பாடுகள்', 'පාලන'], 'Auto': ['Auto', 'ස්වයං'],
  'Alignment': ['சீரமைப்பு', 'පෙළගැස්ම'], 'Add font': ['Font சேர்', 'අකුරු එක් කරන්න'], 'Edge taps': ['ஓரத் தட்டல்', 'දාර තට්ටු'], 'Scan a printed page': ['அச்சிட்ட பக்கத்தை scan செய்', 'මුද්‍රිත පිටුවක් scan කරන්න'],
  'Share book file': ['புத்தகக் கோப்பைப் பகிர்', 'පොත් ගොනුව බෙදාගන්න'],
  'Scan': ['Scan', 'ස්කෑන්'], 'Note': ['குறிப்பு', 'සටහන'], 'Words': ['சொற்கள்', 'වචන'], 'Practise': ['பயிற்சி', 'පුහුණුව'], 'Next word': ['அடுத்த சொல்', 'ඊළඟ වචනය'],
  'Pet the cat': ['பூனையைத் தடவு', 'පූසා අතගාන්න'], 'App language': ['App மொழி', 'යෙදුමේ භාෂාව'],
};

const column = { ta: 0, si: 1 }[settings.lang];

function word(text) {
  const key = text.trim();
  const found = Object.hasOwn(WORDS, key) && WORDS[key][column];
  return found ? text.replace(key, found) : text;
}

function swap(node) {
  if (node.nodeType === 3) {
    if (node.parentElement?.closest('.flow, .measure, .title, .quote, .results, .row.text, textarea, .scanned, .cover')) return;
    const next = word(node.data);
    if (next !== node.data) node.data = next;
    return;
  }
  if (node.nodeType !== 1 || node.matches('.flow, .measure, .title')) return;
  for (const name of ['aria-label', 'placeholder']) {
    if (node.hasAttribute(name)) node.setAttribute(name, word(node.getAttribute(name)));
  }
  node.childNodes.forEach(swap);
}

if (column !== undefined) {
  document.documentElement.lang = 'en';    // books are still hyphenated as English
  new MutationObserver(changes => changes.forEach(c => c.addedNodes.forEach(swap))).observe(document.body, { childList: true, subtree: true });
}
