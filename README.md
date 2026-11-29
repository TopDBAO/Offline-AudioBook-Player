# PageVoice

A mobile-first, offline-first PDF audiobook library. The first preview stores PDF files, extracted page text, bookmarks, settings, and listening positions on the current device using IndexedDB. It uses the device's Web Speech API for live English narration.

> **Preview status:** this is an early runnable prototype, not a finished commercial audiobook app. Test it with copies of your PDFs before relying on it as the only copy of a library.

## What works in this preview

- Responsive dark bookshelf for desktop and mobile.
- Import a selectable-text PDF and save it in the browser's local IndexedDB.
- Extract text one page at a time and split it into sentence-sized narration chunks.
- Read the whole book, one page, or a detected chapter.
- Play, pause, resume, skip sentences, and choose playback speed from 0.5x to 2.5x.
- Use the English voices installed on the device; local voices are preferred automatically.
- Save the current page and sentence position for each book.
- Bookmarks, a sleep timer, listening-time statistics, storage estimate, and progress JSON export/import (restore matches PDFs by original filename and file size).
- Export the original PDF from the local library.
- PWA manifest and service-worker precaching for offline app-shell use after the first successful visit.
- GitHub Pages deployment workflow included.

## Not included yet

- OCR for scanned or image-only PDFs. If a PDF contains page images rather than selectable text, the importer will explain that no text was found.
- Full rendering of the original PDF inside the reader. The preview presents extracted text by page; the original PDF can be opened or exported separately.
- Word-level synchronized highlighting inside the original PDF. The current reader highlights the active sentence in the extracted-text view.
- Downloadable neural TTS voice models. The current build uses voices exposed by the device/browser. A voice marked as remote may require internet; choose a voice marked as on-device for offline narration.
- Guaranteed background or lock-screen speech on iOS PWA. iOS background behavior needs device testing; a Capacitor native wrapper with native audio/TTS integration is the planned route if the PWA does not meet the required behavior.
- Cross-device automatic sync. Each device has its own private local library. Import the same PDFs separately on each device, then use the progress backup/restore controls to transfer matching positions and bookmarks.
- Password-protected PDF handling and PDF layout repair for multi-column academic documents.
- A user-selected permanent library folder. This preview stores books in the browser-managed local library; individual PDFs can be exported to the device Downloads/files area. A custom-folder picker is a follow-up because browser support differs, especially on iPhone.

## Requirements

- Node.js 22 or newer.
- npm.
- A modern browser. Use a current Chrome/Edge on Android/desktop or Safari on iPhone for initial testing.

## Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. For PWA install/offline tests, use an HTTPS deployment (GitHub Pages provides HTTPS) rather than relying on a development server.

## Build

```bash
npm run build
npm run preview
```

## Publish with GitHub Pages

This project is connected to **[TopDBAO/Offline-AudioBook-Player](https://github.com/TopDBAO/Offline-AudioBook-Player)**. The included GitHub Actions workflow restores the source files, installs dependencies, builds the PWA, and deploys it to GitHub Pages on pushes to `main`.

After the first successful **Build and deploy PageVoice** run, open:

**https://topdbao.github.io/Offline-AudioBook-Player/**

The workflow configures GitHub Pages automatically where repository permissions allow it. You can inspect deployment status in the repository's **Actions** tab. The Vite build uses relative asset paths so it works from the repository's project-page URL.

## Install on mobile

### Android

1. Open the deployed HTTPS Pages URL in Chrome.
2. Use the browser menu and choose **Install app** or **Add to Home screen**.
3. Open PageVoice from the home-screen icon once while online so the app shell is cached.
4. Reopen it and test import/playback with Wi-Fi disabled.

### iPhone

1. Open the deployed HTTPS Pages URL in Safari.
2. Tap **Share → Add to Home Screen**.
3. Open PageVoice from the home-screen icon once while online.
4. Import a small test PDF and verify playback both in the foreground and with the screen locked before adding a large library.

On iPhone, keep Safari/PWA open during the first offline test. Background narration and lock-screen behavior can vary; the native iOS app route may be needed for dependable audiobook-style background playback.

## Local privacy and storage notes

- PDF bytes and extracted text are not sent to a PageVoice server. GitHub Pages serves the application code only.
- The same website origin is used on each device, but IndexedDB contents are separate per device/browser profile. This preview uses the browser-managed PageVoice library; an optional custom folder destination is not implemented yet.
- Browser storage can be deleted by the user or browser. PageVoice requests persistent storage where supported, but this is not a replacement for backups.
- A large PDF can require significant temporary memory during text extraction. The app warns before importing files larger than 150 MB and currently rejects files larger than 400 MB. Mobile import performance depends on device RAM and free storage.
- If the browser reports insufficient quota, remove local books or free device storage before retrying.
- Use the export button to save original PDFs separately. The JSON export contains progress metadata and bookmarks, not the PDF files themselves. To restore on another device, import each same PDF first, then restore the JSON backup; matching currently uses the original filename and byte size.

## Technical stack

- React + TypeScript + Vite
- PDF.js (`pdfjs-dist`) for text extraction
- IndexedDB for private on-device storage
- Web Speech API for system text-to-speech
- `vite-plugin-pwa` for manifest and offline app-shell precaching
- GitHub Actions + GitHub Pages for static hosting

## Next development priorities

1. Test the PWA on the user's actual Android/iPhone and desktop browsers.
2. Add a full PDF canvas viewer and sentence/page position mapping.
3. Add progress backup restore and complete library archive/export.
4. Improve chapter detection and text cleanup for fiction PDFs.
5. Add optional downloadable offline neural voices, after measuring model size and device performance.
6. Package the same codebase with Capacitor for native mobile background audio and native TTS where needed.
7. Add local OCR as an optional module for scanned PDFs.
