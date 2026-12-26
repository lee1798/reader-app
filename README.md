# Liboo: a reader that explains words in Tamil

An Android ebook reader (HTML, CSS and JavaScript, packaged with Capacitor).

## Get the APK using only your phone
1. Create a GitHub repository and upload these files, keeping the folders.
2. Make sure `.github/workflows/apk.yml` is there (hidden folders are easy to miss).
3. Open **Actions**, choose **Build APK**, tap **Run workflow**.
4. When it finishes, open the run, download **liboo-apk**, unzip it and install the APK.

## Try it in a browser
`npm start`, then open the forwarded port 8080.

## Translation
Add your own Gemini API key in **Account**. It stays on your phone. Never commit a key.

## Works now
EPUB, PDF (with pinch zoom), TXT and HTML import; duplicate and damaged-file messages; library with sorting, search,
multi-select and shelves; book details; page turning by swipe or tap; page numbers and slider;
contents; in-book search and go to page; bookmarks, highlights, notes, quote export;
footnotes, links, image view; five themes, three fonts, size, spacing, margins, brightness;
word translation and flashcards; page turn animations; pinch to resize; volume-button turning;
orientation lock; your own fonts; first-time tips; holiday snow; pet the cat; phone scan, file manager, folder-linked shelves; continuous scrolling; home screen widget; app language (English, Tamil, Sinhala; main labels).

## Not built yet
Sign-in and sync, camera page scan. PDF search and bookmarks.

## Code map
`www/js/books.js` import, `reader.js` reading screen, `app.js` library and account,
`db.js` storage, `translate.js` Gemini, `util.js` helpers.
