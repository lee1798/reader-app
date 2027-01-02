// App language. English text in the screens is swapped for Tamil or Sinhala as it appears.
// Book text, titles and notes are never touched.
import { settings } from './util.js';

// English: [Tamil, Sinhala]
const WORDS = {
  'Add an EPUB, MOBI, PDF, TXT or HTML file from your phone.': ['உங்கள் phone-இலிருந்து EPUB, MOBI, PDF, TXT அல்லது HTML file ஒன்றைச் சேர்க்கவும்.', 'ඔබේ phone එකෙන් EPUB, MOBI, PDF, TXT හෝ HTML file එකක් එක් කරන්න.'],
  'Close search': ['தேடலை மூடு', 'සෙවීම වසන්න'],
  'Next match': ['அடுத்தது', 'ඊළඟ'],
  'Previous match': ['முந்தையது', 'පෙර'],
  'All results': ['எல்லா முடிவுகள்', 'සියලු ප්‍රතිඵල'],
  'Read ›': ['வாசிக்க ›', 'කියවන්න ›'],
  'Black': ['கறுப்பு', 'කළු'],
  'Dark': ['இருள்', 'අඳුරු'],
  'Night blue': ['இரவு நீலம்', 'රාත්‍රී නිල්'],
  'Mint': ['புதினா', 'මින්ට්'],
  'Old book themes': ['பழைய புத்தக themes', 'පැරණි පොත් තේමා'],
  'Parchment': ['தோல் காகிதம்', 'පාච්මන්ට්'], 'Paperback': ['பழைய Paperback', 'පේපර්බැක්'], 'Manuscript': ['கையெழுத்துப் பிரதி', 'අත්පිටපත'], 'Ivory': ['தந்த நிறம்', 'ඇත්දළ'], 'Newsprint': ['செய்தித்தாள்', 'පුවත්පත්'], 'Candlelight': ['மெழுகுவர்த்தி ஒளி', 'ඉටිපන්දම් එළිය'],
  'Font': ['Font', 'අකුරු'], 'Cancel': ['ரத்து', 'අවලංගු'], 'Your fonts': ['உங்கள் fonts', 'ඔබේ අකුරු'], 'Remove this font?': ['இந்த font-ஐ அகற்றவா?', 'මෙම අකුරු ඉවත් කරන්නද?'], 'Font removed.': ['Font அகற்றப்பட்டது.', 'අකුරු ඉවත් කළා.'],
  'Sepia': ['செபியா', 'සීපියා'],
  'Rose': ['ரோஜா', 'රෝස'],
  'White': ['வெள்ளை', 'සුදු'],
  'Book style: justified with hyphens': ['புத்தக பாணி: hyphen உடன் இருபுற சீரமைப்பு', 'පොත් ශෛලිය: hyphen සහිත justify'],
  'Page layout': ['பக்க அமைப்பு', 'පිටු සැලැස්ම'],
  'Holiday wishes: Off': ['விடுமுறை வாழ்த்துக்கள்: Off', 'නිවාඩු සුබපැතුම්: Off'],
  'Holiday wishes: On': ['விடுமுறை வாழ்த்துக்கள்: On', 'නිවාඩු සුබපැතුම්: On'],
  'Library': ['நூலகம்', 'පුස්තකාලය'], 'Cards': ['அட்டைகள்', 'වචන කාඩ්'], 'Account': ['கணக்கு', 'ගිණුම'],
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
  'Add key': ['Key சேர்', 'Key එක් කරන්න'],
  'Pet the cat': ['பூனையைத் தடவு', 'පූසා අතගාන්න'], 'App language': ['App மொழி', 'යෙදුමේ භාෂාව'],
  'Thank you': ['நன்றி', 'ස්තූතියි'], 'All': ['எல்லாம்', 'සියල්ල'], 'Title, A to Z': ['தலைப்பு, A–Z', 'මාතෘකාව, A–Z'], 'Author, A to Z': ['எழுத்தாளர், A–Z', 'කර්තෘ, A–Z'],
  'Reading progress': ['வாசித்த அளவு', 'කියවූ ප්‍රමාණය'], 'File size': ['File அளவு', 'ගොනු ප්‍රමාණය'],
  'EPUB, MOBI, PDF, TXT or HTML files. You can pick several.': ['EPUB, MOBI, PDF, TXT அல்லது HTML files. ஒன்றுக்கு மேற்பட்டவற்றைத் தெரிவு செய்யலாம்.', 'EPUB, PDF, TXT හෝ HTML ගොනු. කිහිපයක් තෝරාගත හැක.'],
  'Create and add': ['உருவாக்கிச் சேர்', 'සාදා එක් කරන්න'], 'No shelves yet. Tap + to create one.': ['இன்னும் அடுக்குகள் இல்லை. + ஐத் தட்டி உருவாக்கவும்.', 'තවම රාක්ක නැත. එකක් සෑදීමට + තට්ටු කරන්න.'],
  'Create from a phone folder': ['போன் folder-இலிருந்து உருவாக்கு', 'දුරකථන ෆෝල්ඩරයකින් සාදන්න'],
  'No words yet': ['இன்னும் சொற்கள் இல்லை', 'තවම වචන නැත'], 'Select a word while reading, tap Translate, then save it here.': ['வாசிக்கும்போது ஒரு சொல்லைத் தெரிவு செய்து, மொழிபெயர் என்பதைத் தட்டி, சேமிக்கவும்.', 'කියවන විට වචනයක් තෝරා, පරිවර්තනය තට්ටු කර, සුරකින්න.'],
  'Select a word, tap Translate, then save it.': ['ஒரு சொல்லைத் தெரிவு செய்து, மொழிபெயர் என்பதைத் தட்டி, சேமிக்கவும்.', 'වචනයක් තෝරා, පරිවර්තනය තට්ටු කර, සුරකින්න.'],
  'Using Liboo without an account': ['Account இல்லாமல் Liboo பயன்படுத்துகிறீர்கள்', 'ගිණුමක් නොමැතිව Liboo භාවිතා කරයි'], 'Your books and words stay on this phone.': ['உங்கள் புத்தகங்களும் சொற்களும் இந்த போனிலேயே இருக்கும்.', 'ඔබේ පොත් සහ වචන මෙම දුරකථනයේම පවතී.'],
  'Translation': ['மொழிபெயர்ப்பு', 'පරිවර්තනය'], 'Reading': ['வாசிப்பு', 'කියවීම'], 'Extras': ['மற்றவை', 'අමතර'], 'Advanced': ['மேம்பட்டவை', 'උසස්'],
  'Gemini API key': ['Gemini API key', 'Gemini API key'], 'Gemini model': ['Gemini model', 'Gemini model'],
  'The key is saved only on this phone. Text you translate and pages you scan are sent to Google.': ['Key இந்த போனில் மட்டுமே சேமிக்கப்படும். நீங்கள் மொழிபெயர்க்கும் எழுத்தும் scan செய்யும் பக்கங்களும் Google-க்கு அனுப்பப்படும்.', 'Key එක සුරැකෙන්නේ මෙම දුරකථනයේ පමණි. ඔබ පරිවර්තනය කරන පෙළ සහ ස්කෑන් කරන පිටු Google වෙත යවනු ලැබේ.'],
  'Your data': ['உங்கள் தரவு', 'ඔබේ දත්ත'], 'Save a backup': ['Backup சேமி', 'Backup එකක් සුරකින්න'], 'Restore a backup': ['Backup-ஐ மீட்டெடு', 'Backup එකක් ප්‍රතිසාධනය කරන්න'], 'Copy the error report': ['Error report-ஐ copy செய்', 'දෝෂ වාර්තාව පිටපත් කරන්න'],
  'Save a copy of your reading places, bookmarks, highlights and words. Keep it safe: deleting the app deletes them.': ['நீங்கள் வாசித்த இடங்கள், bookmarks, highlights, சொற்கள் ஆகியவற்றின் copy ஒன்றைச் சேமிக்கவும். பத்திரமாக வைக்கவும்: app-ஐ நீக்கினால் அவையும் அழியும்.', 'ඔබ කියවූ ස්ථාන, පිටු සලකුණු, උද්දීපන සහ වචන පිටපතක් සුරකින්න. එය ආරක්ෂිතව තබන්න: යෙදුම මැකුවොත් ඒවාද මැකේ.'],
  'Holiday snow: On': ['விடுமுறைப் பனி: On', 'නිවාඩු හිම: On'], 'Holiday snow: Off': ['விடுமுறைப் பனி: Off', 'නිවාඩු හිම: Off'],
  'Bookmarks and notes': ['புக்மார்க்குகளும் குறிப்புகளும்', 'පිටු සලකුණු සහ සටහන්'], 'Nothing saved yet.': ['இன்னும் எதுவும் சேமிக்கப்படவில்லை.', 'තවම කිසිවක් සුරැකී නැත.'],
  'Word breaking (hyphens)': ['சொல் பிரிப்பு (hyphens)', 'වචන බිඳීම (hyphens)'], 'Text and nothing more': ['எழுத்து மட்டும்', 'පෙළ පමණි'],
  'Shift': ['நகர்த்து', 'තල්ලුව'], 'Overlay': ['மேலே வருதல்', 'උඩින් ඒම'], 'Withdraw': ['விலகுதல்', 'ඉවත් වීම'], 'Vertical': ['செங்குத்து', 'සිරස්'], 'Scrolling': ['Scroll', 'Scroll'], 'None': ['எதுவுமில்லை', 'කිසිවක් නැත'],
  'Left = next': ['இடது = அடுத்தது', 'වම = ඊළඟ'], 'Right = next': ['வலது = அடுத்தது', 'දකුණ = ඊළඟ'], 'Previous': ['முந்தையது', 'පෙර'], 'Next': ['அடுத்தது', 'ඊළඟ'], 'Menu': ['Menu', 'මෙනුව'],
  'Volume buttons turn pages': ['Volume பொத்தான்கள் பக்கம் திருப்பும்', 'Volume බොත්තම් පිටු පෙරළයි'],
  'Already in your cards.': ['ஏற்கனவே அட்டைகளில் உள்ளது.', 'දැනටමත් කාඩ්පත්වල ඇත.'],
  'Remove highlight': ['Highlight-ஐ நீக்கு', 'උද්දීපනය ඉවත් කරන්න'], 'Remove highlight and note': ['Highlight-ஐயும் குறிப்பையும் நீக்கு', 'උද්දීපනය සහ සටහන ඉවත් කරන්න'],
  'Share all quotes': ['எல்லா quotes-ஐயும் பகிர்', 'සියලු උපුටන බෙදාගන්න'], 'Save as a text file': ['Text file ஆகச் சேமி', 'Text ගොනුවක් ලෙස සුරකින්න'], 'Scan results': ['Scan முடிவுகள்', 'ස්කෑන් ප්‍රතිඵල'],
};

// English with a number in it: [pattern, Tamil, Sinhala], where # stands for the number.
const COUNTS = [
  [/^All books · (\d+)$/, 'எல்லாப் புத்தகங்கள் · #', 'සියලු පොත් · #'],
  [/^(\d+) selected$/, '# தெரிவு', '# තෝරා ඇත'],
  [/^(\d+) saved words?$/, 'சேமித்த சொற்கள்: #', 'සුරැකි වචන: #'],
];

const column = { ta: 0, si: 1 }[settings.lang];

function word(text) {
  const key = text.trim();
  const found = Object.hasOwn(WORDS, key) && WORDS[key][column];
  if (found) return text.replace(key, found);
  for (const [pattern, ...words] of COUNTS) {
    const match = key.match(pattern);
    if (match) return text.replace(key, words[column].replace('#', match[1]));
  }
  return text;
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
