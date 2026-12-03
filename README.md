# VEYRA

A private, fully offline document workspace for Windows 10 and 11.

No accounts, no cloud, no telemetry, no ads. Documents and everything VEYRA knows about them stay on your computer.

## Milestone 1 (this version)

**Core workspace**
- Windows 11 style interface with Mica backdrop (Windows 11), dark / light / system themes, accent colours, three density levels, interface text scaling, high contrast and reduced motion.
- Library home screen: continue reading, pinned, favourites and recent documents with cover thumbnails, page count, size, last-opened time and reading position. Grid or list view, filtering, sorting and customisable sections.
- Open files from the dialog, Windows Explorer ("Open with", per-user and opt-in), drag and drop (files or folders), or by browsing a folder.
- Tabs: drag to reorder, pin, duplicate, close others, reopen closed tabs, middle-click to close, and session restore. Each tab keeps its own page, zoom and layout.
- Command palette (Ctrl+K) with fuzzy search over commands, tabs, recent documents and page numbers.
- Settings for appearance, reader defaults, library, privacy and a keyboard shortcut reference. Library backup to a single file.
- Local SQLite storage with migrations, WAL journaling and transactions.

**PDF reader** (Mozilla PDF.js, all assets bundled)
- Continuous, single page, two-page, two-page with cover and horizontal layouts.
- Presentation mode (F5), full screen (F11) and a focus mode without toolbars.
- Fit width, fit page, actual size, preset and custom zoom, Ctrl + mouse wheel zoom and touchpad pinch zoom around the pointer.
- Virtualised page thumbnails, document outline, bookmarks, back / forward history and go-to-page.
- Find with match case, whole words, highlight all and match count.
- Text selection and copying, internal links, and web links that never open without confirmation.
- Rotation, night (inverted) and sepia page colours.
- Password-protected PDFs, document properties and an encryption / signature-field notice.
- Reading position, zoom and layout saved automatically and restored on reopen.
- Only visible pages are rendered, so documents with thousands of pages stay responsive.

## Roadmap

| Milestone | Scope |
|---|---|
| 2 | PDF annotations (highlight, underline, notes, drawing, shapes) with undo / redo, saved into the PDF or a local layer |
| 3 | PDF page management, merge / split, compression, export to images and text, forms, permanent redaction |
| 4 | Offline OCR (Tesseract) and full-text library indexing |
| 5 | E-books (EPUB, MOBI, AZW3) and TXT / Markdown |
| 6 | Word, spreadsheet and presentation viewers using a bundled LibreOffice engine |

## Building

Windows installers are built automatically by GitHub Actions on every push to `main`. Open the latest run under **Actions → Build** and download the `VEYRA-windows-installers` artifact (an `.exe` setup and an `.msi`).

To build locally on Windows you need Node.js 22, the Rust toolchain and the WebView2 runtime (included with Windows 11):

```
npm install
npx tauri dev      # run in development
npx tauri build    # create installers in src-tauri/target/release/bundle
```

## Privacy

VEYRA makes no network connections of its own. The only way anything leaves your computer is when you confirm opening a web link found inside a document, which hands it to your browser.

Library data (settings, recent documents, reading positions, bookmarks) is stored in `%APPDATA%\app.veyra.desktop\veyra.db`.
