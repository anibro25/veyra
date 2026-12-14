# VEYRA

A private, offline-first document workspace for Windows, macOS and Linux.

No accounts, no cloud, no telemetry, no ads. Documents and everything VEYRA knows about them stay on your computer.

## New in version 0.3

- **Music while you read.** Open it from the headphones button or with Ctrl+Alt+M:
  - search YouTube or Audius (free full-length music)
  - paste a YouTube video or playlist link, or a Spotify playlist, album or song link (Spotify songs play in full through matching YouTube uploads)
  - internet radio stations by mood (lo-fi, jazz, classical, piano and more)
  - your own music folders (MP3, M4A, FLAC, OGG, WAV), fully offline
  - live, time-synced lyrics from LRCLIB (or a matching `.lrc` file), click a line to jump there
  - queue with drag to reorder, shuffle, repeat, saved playlists, and a mini player in the title bar
  - Ctrl+Alt+Space play/pause, Ctrl+Alt+→ / ← next and previous
- **Large PDFs:** page thumbnails and captures no longer keep every page's images in memory, which made the last pages of 300–400 page scanned PDFs fail to render.
- **Windows:** the system title bar no longer appears on top of VEYRA's own, and touchpad swipes no longer bounce or slide the whole window.

## What's in version 0.2

**Workspace and look**
- Custom title bar with tabs (Windows), native window controls elsewhere; reopens maximized or full screen if it was closed that way.
- Wallpaper engine: built-in gradient wallpapers or your own picture, showing through glass toolbars and sidebars, with blur, dim and transparency controls. Mica on Windows 11 when no wallpaper is set.
- Modular sidebars: Pages, Bookmarks, Outline, Annotations and Document information are collapsible sections that can be moved between the left and right sidebars and reordered; both sidebars are resizable.
- Tab groups: Ctrl+click tabs (or use the tab menu) to stack them into a coloured, named group that collapses and can open side by side.
- Split view, side by side or stacked, with synchronized scrolling and draggable divider. Works with the same document (different pages) or two documents.
- Command palette (Ctrl+K or Ctrl+P) for every command, tool, setting toggle, tab, recent document and canvas; it also opens pasted `veyra://` links.
- Fully customizable keyboard shortcuts with conflict handling.

**Annotations (Samsung Notes–style)**
- Floating toolbar on selected text: highlight (with colour palette), underline, strikethrough, squiggly, comment, copy, copy link, send to canvas, mark for redaction.
- Pen with pressure and smoothing, highlighter, stroke eraser, rectangles, ellipses, lines, arrows, text boxes and sticky notes; "draw with pen only" palm rejection.
- Lasso selection of handwriting and objects: move, resize, recolour, change thickness and opacity, duplicate, delete.
- Copy, cut and paste annotations — also into other apps as a picture plus a Markdown link back; paste images from the clipboard straight onto a page.
- Crop / capture any area of a page to the clipboard, a PNG file, a canvas card, or back onto a page.
- Undo / redo, an annotations panel with search and filters, and exports to Markdown (Obsidian-ready links), JSON or a flattened PDF.
- Annotations live in a local layer and never modify the original file unless you export a flattened copy.

**Deep links and canvas**
- Links to a page, an area or a text selection (`veyra://open?file=…&page=…&rect=…`). Opening one jumps to the spot and flashes it. On Windows, the link scheme can be registered so Obsidian and other apps open VEYRA links.
- Hover previews of linked areas, and a "Linked from" list of notes and canvases that point to the current document.
- Infinite canvas as a tab or a bottom drawer: Markdown notes, sticky notes, images, live page and area cards, freehand ink and connectors. Paste or drop images, links and annotations onto it. Export to Obsidian's open JSON Canvas format.

**PDF tools**
- Organize view: drag to reorder, multi-select, rotate, duplicate, delete, extract, insert blank / lined / grid / dot / Cornell pages, insert PDFs or images. Annotations and bookmarks move with their pages. Page edits can be undone until saved.
- Save (with an automatic backup of the previous version) and Save as.
- Fillable forms, auto-fill from a local profile, highlighted fields; saved signatures (draw, type or image), check / cross / date stamps.
- Permanent redaction: marked pages are rebuilt as images with the areas blacked out; form data, embedded files, JavaScript and metadata are removed. Separate "remove hidden metadata".
- Merge PDFs, images (JPG, PNG, WebP, GIF, BMP) to PDF, pages to PNG/JPEG, text extraction, copy page as image.

**From 0.1:** fast PDF.js reader with layouts, presentation and focus modes, search, outline, bookmarks, history, night and sepia page colours, password-protected PDFs, reading position restore, library home screen and session restore.

## Not yet included

- Editing the existing text of a PDF in place (planned; needs a PDF layout engine).
- Certificate-based (PKI) digital signatures and AES password encryption.
- OCR, e-books, Office documents and the web (PWA) version.

## Building

Installers are built by GitHub Actions on every push to `main` for Windows (`.exe`, `.msi`), macOS (`.dmg`) and Linux (`.AppImage`, `.deb`). Open the latest run under **Actions → Build** and download the artifact for your system.

Local builds need Node.js 22, the Rust toolchain and the platform's WebView (WebView2 on Windows):

```
npm install
npx tauri dev      # run in development
npx tauri build    # create installers in src-tauri/target/release/bundle
```

## Privacy

Documents never leave your computer. VEYRA makes no network connections of its own except for the optional music player, and only after you turn on online music: then it talks to YouTube, Spotify's public embed pages, Audius, radio-browser.info and LRCLIB (lyrics), and only to find and play music. Music from your own folders works with online music off. Opening a web link found inside a document hands it to your browser after you confirm.

Library data (settings, recent documents, reading positions, bookmarks, annotations, canvases, signatures) is stored in VEYRA's app data folder (`%APPDATA%\app.veyra.desktop` on Windows). Backups made before saving are kept in its `backups` subfolder.
