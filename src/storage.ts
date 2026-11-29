import type { AppSettings, BookMeta, Bookmark, PageRecord } from './types';

const DB_NAME = 'pagevoice-local-library';
const DB_VERSION = 1;
let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('documents')) db.createObjectStore('documents', { keyPath: 'bookId' });
      if (!db.objectStoreNames.contains('pages')) {
        const pages = db.createObjectStore('pages', { keyPath: ['bookId', 'pageNumber'] });
        pages.createIndex('byBook', 'bookId', { unique: false });
      }
      if (!db.objectStoreNames.contains('bookmarks')) {
        const bookmarks = db.createObjectStore('bookmarks', { keyPath: 'id' });
        bookmarks.createIndex('byBook', 'bookId', { unique: false });
      }
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open local library database.'));
    request.onblocked = () => reject(new Error('Please close other PageVoice tabs and try again.'));
  });
  return dbPromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Local storage request failed.'));
  });
}

export async function getBooks(): Promise<BookMeta[]> {
  const db = await openDatabase();
  const books = await requestResult(db.transaction('books', 'readonly').objectStore('books').getAll() as IDBRequest<BookMeta[]>);
  return books.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
}

export async function getBook(id: string): Promise<BookMeta | undefined> {
  const db = await openDatabase();
  return requestResult(db.transaction('books', 'readonly').objectStore('books').get(id));
}

export async function getDocument(bookId: string): Promise<Blob | undefined> {
  const db = await openDatabase();
  const row = await requestResult(db.transaction('documents', 'readonly').objectStore('documents').get(bookId));
  return row?.blob as Blob | undefined;
}

export async function getPages(bookId: string): Promise<PageRecord[]> {
  const db = await openDatabase();
  const tx = db.transaction('pages', 'readonly');
  const rows = await requestResult(tx.objectStore('pages').index('byBook').getAll(bookId) as IDBRequest<PageRecord[]>);
  return rows.sort((a, b) => a.pageNumber - b.pageNumber);
}

export async function saveImportedBook(book: BookMeta, blob: Blob, pages: PageRecord[]): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['books', 'documents', 'pages'], 'readwrite');
    tx.objectStore('books').put(book);
    tx.objectStore('documents').put({ bookId: book.id, blob });
    const pageStore = tx.objectStore('pages');
    for (const page of pages) pageStore.put(page);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not save this book to local storage.'));
    tx.onabort = () => reject(tx.error ?? new Error('Saving was interrupted. Check available device storage.'));
  });
}

export async function saveBook(book: BookMeta): Promise<void> {
  const db = await openDatabase();
  await requestResult(db.transaction('books', 'readwrite').objectStore('books').put(book));
}

export async function saveProgress(bookId: string, pageNumber: number, segmentIndex: number, completed = false): Promise<void> {
  const book = await getBook(bookId);
  if (!book) return;
  book.progressPage = pageNumber;
  book.progressSegment = segmentIndex;
  book.completed = completed;
  book.lastOpenedAt = Date.now();
  await saveBook(book);
}

export async function deleteBook(bookId: string): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['books', 'documents', 'pages', 'bookmarks'], 'readwrite');
    tx.objectStore('books').delete(bookId);
    tx.objectStore('documents').delete(bookId);
    const pages = tx.objectStore('pages').index('byBook');
    const pageRequest = pages.openCursor(IDBKeyRange.only(bookId));
    pageRequest.onsuccess = () => {
      const cursor = pageRequest.result;
      if (cursor) { cursor.delete(); cursor.continue(); }
    };
    const bookmarks = tx.objectStore('bookmarks').index('byBook');
    const bookmarkRequest = bookmarks.openCursor(IDBKeyRange.only(bookId));
    bookmarkRequest.onsuccess = () => {
      const cursor = bookmarkRequest.result;
      if (cursor) { cursor.delete(); cursor.continue(); }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not remove this book.'));
  });
}

export async function addBookmark(bookId: string, pageNumber: number, segmentIndex: number, label: string): Promise<Bookmark> {
  const bookmark: Bookmark = { id: crypto.randomUUID(), bookId, pageNumber, segmentIndex, label, createdAt: Date.now() };
  const db = await openDatabase();
  await requestResult(db.transaction('bookmarks', 'readwrite').objectStore('bookmarks').put(bookmark));
  return bookmark;
}

export async function getBookmarks(bookId: string): Promise<Bookmark[]> {
  const db = await openDatabase();
  const rows = await requestResult(db.transaction('bookmarks', 'readonly').objectStore('bookmarks').index('byBook').getAll(bookId) as IDBRequest<Bookmark[]>);
  return rows.sort((a, b) => a.pageNumber - b.pageNumber || a.segmentIndex - b.segmentIndex);
}

export async function removeBookmark(id: string): Promise<void> {
  const db = await openDatabase();
  await requestResult(db.transaction('bookmarks', 'readwrite').objectStore('bookmarks').delete(id));
}

const defaultSettings: AppSettings = {
  id: 'main', defaultRate: 1, preferredVoice: '', storageLocation: 'managed', lastBookId: null,
  dailyGoalMinutes: 30, totalListeningSeconds: 0, listeningDay: new Date().toISOString().slice(0, 10), todayListeningSeconds: 0
};

export async function getSettings(): Promise<AppSettings> {
  const db = await openDatabase();
  const saved = await requestResult(db.transaction('settings', 'readonly').objectStore('settings').get('main')) as AppSettings | undefined;
  if (!saved) return defaultSettings;
  const today = new Date().toISOString().slice(0, 10);
  return saved.listeningDay === today ? saved : { ...saved, listeningDay: today, todayListeningSeconds: 0 };
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await openDatabase();
  await requestResult(db.transaction('settings', 'readwrite').objectStore('settings').put(settings));
}

export async function addListeningTime(seconds: number): Promise<AppSettings> {
  const settings = await getSettings();
  settings.totalListeningSeconds += seconds;
  settings.todayListeningSeconds += seconds;
  await saveSettings(settings);
  return settings;
}

export async function getStorageEstimate(): Promise<{ usage?: number; quota?: number; persistent?: boolean }> {
  const estimate = await navigator.storage?.estimate?.();
  const persistent = await navigator.storage?.persisted?.();
  return { usage: estimate?.usage, quota: estimate?.quota, persistent };
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  try { return await navigator.storage.persist(); } catch { return false; }
}

export async function exportBookPdf(bookId: string): Promise<void> {
  const [book, blob] = await Promise.all([getBook(bookId), getDocument(bookId)]);
  if (!book || !blob) throw new Error('The PDF file could not be found in this device library.');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = book.fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportProgressJson(): Promise<void> {
  const [books, db, settings] = await Promise.all([getBooks(), openDatabase(), getSettings()]);
  const bookmarkRows = await requestResult(db.transaction('bookmarks', 'readonly').objectStore('bookmarks').getAll()) as Bookmark[];
  const backup = { format: 'pagevoice-progress', version: 1, exportedAt: new Date().toISOString(), books, bookmarks: bookmarkRows, settings };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `pagevoice-progress-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importProgressJson(file: File): Promise<{ restoredBooks: number; restoredBookmarks: number; skippedBooks: number }> {
  const parsed = JSON.parse(await file.text()) as {
    format?: string;
    version?: number;
    books?: Array<Partial<BookMeta>>;
    bookmarks?: Array<Partial<Bookmark>>;
    settings?: Partial<AppSettings>;
  };
  if (parsed.format !== 'pagevoice-progress' || parsed.version !== 1 || !Array.isArray(parsed.books)) {
    throw new Error('This is not a supported PageVoice progress backup.');
  }
  const existing = await getBooks();
  const currentSettings = parsed.settings ? await getSettings() : null;
  const idMap = new Map<string, string>();
  let restoredBooks = 0;
  let skippedBooks = 0;
  const db = await openDatabase();
  const tx = db.transaction(['books', 'bookmarks', 'settings'], 'readwrite');
  const txDone = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not restore this backup.'));
    tx.onabort = () => reject(tx.error ?? new Error('Restoring the backup was interrupted.'));
  });
  const bookStore = tx.objectStore('books');
  for (const saved of parsed.books) {
    if (!saved.id || !saved.fileName || typeof saved.sizeBytes !== 'number') { skippedBooks++; continue; }
    const match = existing.find(book => book.id === saved.id)
      ?? existing.find(book => book.fileName === saved.fileName && book.sizeBytes === saved.sizeBytes);
    if (!match) { skippedBooks++; continue; }
    idMap.set(saved.id, match.id);
    const updated: BookMeta = {
      ...match,
      progressPage: Math.min(match.pageCount, Math.max(1, Number(saved.progressPage) || 1)),
      progressSegment: Math.max(0, Number(saved.progressSegment) || 0),
      completed: Boolean(saved.completed),
      playbackRate: Math.min(2.5, Math.max(0.5, Number(saved.playbackRate) || 1)),
      voiceName: typeof saved.voiceName === 'string' ? saved.voiceName : match.voiceName,
      lastOpenedAt: typeof saved.lastOpenedAt === 'number' ? saved.lastOpenedAt : match.lastOpenedAt
    };
    bookStore.put(updated);
    restoredBooks++;
  }
  let restoredBookmarks = 0;
  if (Array.isArray(parsed.bookmarks)) {
    const bookmarkStore = tx.objectStore('bookmarks');
    for (const saved of parsed.bookmarks) {
      if (!saved.bookId || !idMap.has(saved.bookId) || typeof saved.pageNumber !== 'number') continue;
      const bookId = idMap.get(saved.bookId)!;
      const matchedBook = existing.find(book => book.id === bookId);
      if (!matchedBook) continue;
      bookmarkStore.put({
        id: crypto.randomUUID(), bookId,
        pageNumber: Math.min(matchedBook.pageCount, Math.max(1, saved.pageNumber)),
        segmentIndex: Math.max(0, Number(saved.segmentIndex) || 0),
        label: typeof saved.label === 'string' ? saved.label.slice(0, 160) : `Page ${saved.pageNumber}`,
        createdAt: typeof saved.createdAt === 'number' ? saved.createdAt : Date.now()
      } satisfies Bookmark);
      restoredBookmarks++;
    }
  }
  if (parsed.settings && typeof parsed.settings === 'object') {
    const current = currentSettings!;
    const savedSettings = parsed.settings;
    const updatedSettings: AppSettings = {
      ...current,
      defaultRate: Math.min(2.5, Math.max(0.5, Number(savedSettings.defaultRate) || current.defaultRate)),
      preferredVoice: typeof savedSettings.preferredVoice === 'string' ? savedSettings.preferredVoice : current.preferredVoice,
      dailyGoalMinutes: Math.max(5, Number(savedSettings.dailyGoalMinutes) || current.dailyGoalMinutes),
      totalListeningSeconds: Math.max(current.totalListeningSeconds, Number(savedSettings.totalListeningSeconds) || 0),
      lastBookId: savedSettings.lastBookId && idMap.has(savedSettings.lastBookId) ? idMap.get(savedSettings.lastBookId)! : current.lastBookId
    };
    tx.objectStore('settings').put(updatedSettings);
  }
  await txDone;
  return { restoredBooks, restoredBookmarks, skippedBooks };
}
