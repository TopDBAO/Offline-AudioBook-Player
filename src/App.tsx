import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  ArrowLeft, AudioLines, Bookmark, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight,
  CircleHelp, Clock3, Download, FileText, Headphones, HardDrive, Library, ListMusic,
  MoreHorizontal, Pause, Play, Plus, Search, Settings, ShieldCheck, SkipBack, SkipForward,
  SlidersHorizontal, Sparkles, Trash2, Upload, Volume2, X
} from 'lucide-react';
import type { AppSettings, BookMeta, Bookmark as BookBookmark, ChapterRange, PageRecord, ReadingMode } from './types';
import { addBookmark, addListeningTime, deleteBook, exportBookPdf, exportProgressJson, importProgressJson, getBook, getBookmarks, getBooks, getDocument, getPages, getSettings, getStorageEstimate, removeBookmark, requestPersistentStorage, saveBook, saveImportedBook, saveProgress, saveSettings } from './storage';
import { createBookRecord, detectChapters, extractPdf } from './pdf';
import './styles.css';

type View = 'library' | 'reader' | 'settings';
type PlaybackState = 'stopped' | 'playing' | 'paused';
type VoiceOption = SpeechSynthesisVoice & { localService?: boolean };

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, index)).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatTime(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function progressPercent(book: BookMeta): number {
  if (book.completed) return 100;
  return Math.min(99, Math.max(0, Math.round(((book.progressPage - 1) / Math.max(1, book.pageCount)) * 100)));
}

function getCoverStyle(book: BookMeta): CSSProperties {
  const palettes = [
    ['#343039', '#17171b'], ['#3c322b', '#1d1816'], ['#283943', '#131c20'],
    ['#3e3430', '#1d1918'], ['#383b30', '#191c17'], ['#3d303d', '#1b1720']
  ];
  const index = [...book.title].reduce((sum, char) => sum + char.charCodeAt(0), 0) % palettes.length;
  return { background: `linear-gradient(145deg, ${palettes[index][0]}, ${palettes[index][1]})` };
}

function BookCover({ book, compact = false }: { book: BookMeta; compact?: boolean }) {
  return (
    <div className={`book-cover ${compact ? 'book-cover-compact' : ''}`} style={getCoverStyle(book)}>
      <div className="cover-topline">PAGEVOICE COLLECTION</div>
      <div className="cover-art"><BookOpen size={compact ? 24 : 36} strokeWidth={1.15} /></div>
      <div className="cover-title">{book.title}</div>
      <div className="cover-author">{book.author}</div>
    </div>
  );
}

function EmptyLibrary({ onImport }: { onImport: () => void }) {
  return (
    <div className="empty-state">
      <div className="empty-icon"><Library size={30} /></div>
      <h2>Your bookshelf is waiting</h2>
      <p>Import a PDF to turn it into a personal audiobook. Your books stay on this device.</p>
      <button className="button button-primary" onClick={onImport}><Upload size={17} /> Import your first PDF</button>
    </div>
  );
}

function ProgressBar({ value }: { value: number }) {
  return <div className="progress-track"><div className="progress-fill" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>;
}

function ReaderText({
  page,
  activeSegment,
  onChooseSegment
}: {
  page: PageRecord | undefined;
  activeSegment: number;
  onChooseSegment: (index: number) => void;
}) {
  if (!page) return <div className="reader-text-empty">Choose a page to begin listening.</div>;
  if (!page.segments.length) return <div className="reader-text-empty">No selectable text was found on this page.</div>;
  return (
    <div className="sentence-list">
      {page.segments.map((sentence, index) => (
        <button
          key={`${page.pageNumber}-${index}`}
          className={`sentence-line ${activeSegment === index ? 'sentence-active' : ''}`}
          onClick={() => onChooseSegment(index)}
          title="Start listening from this sentence"
        >
          <span className="sentence-index">{String(index + 1).padStart(2, '0')}</span>
          <span>{sentence}</span>
          {activeSegment === index && <AudioLines size={15} className="sentence-wave" />}
        </button>
      ))}
    </div>
  );
}

export default function App() {
  const [view, setView] = useState<View>('library');
  const [books, setBooks] = useState<BookMeta[]>([]);
  const [activeBook, setActiveBook] = useState<BookMeta | null>(null);
  const [pages, setPages] = useState<PageRecord[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [currentSegment, setCurrentSegment] = useState(0);
  const [playback, setPlayback] = useState<PlaybackState>('stopped');
  const [playbackMode, setPlaybackMode] = useState<ReadingMode>('book');
  const wholeBookPlaybackRef = useRef(true);
  const [chapters, setChapters] = useState<ChapterRange[]>([]);
  const [selectedChapter, setSelectedChapter] = useState(0);
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [bookmarks, setBookmarks] = useState<BookBookmark[]>([]);
  const [search, setSearch] = useState('');
  const [importStatus, setImportStatus] = useState<{ active: boolean; message: string; progress: number }>({ active: false, message: '', progress: 0 });
  const [toast, setToast] = useState('');
  const [storage, setStorage] = useState<{ usage?: number; quota?: number; persistent?: boolean }>({});
  const [showSleepTimer, setShowSleepTimer] = useState(false);
  const [sleepMinutes, setSleepMinutes] = useState(0);
  const [sleepRemaining, setSleepRemaining] = useState(0);
  const [readerPanel, setReaderPanel] = useState<'text' | 'bookmarks'>('text');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const progressInputRef = useRef<HTMLInputElement>(null);
  const playbackStateRef = useRef<PlaybackState>('stopped');
  const queueEndPageRef = useRef(0);
  const activeVoiceRef = useRef<VoiceOption | null>(null);
  const speechRateRef = useRef(1);
  const currentBookRef = useRef<BookMeta | null>(null);
  const pagesRef = useRef<PageRecord[]>([]);
  const [currentSentence, setCurrentSentence] = useState('');

  useEffect(() => {
    document.getElementById('startup-fallback')?.remove();
  }, []);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 3400);
  }, []);

  const stopPlayback = useCallback(() => {
    playbackStateRef.current = 'stopped';
    setPlayback('stopped');
    try { window.speechSynthesis?.cancel(); } catch { /* no speech engine */ }
  }, []);

  const refreshBooks = useCallback(async () => {
    const rows = await getBooks();
    setBooks(rows);
    return rows;
  }, []);

  const refreshStorage = useCallback(async () => {
    try { setStorage(await getStorageEstimate()); } catch { /* storage estimates are optional */ }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [rows, savedSettings] = await Promise.all([getBooks(), getSettings()]);
        if (cancelled) return;
        setBooks(rows);
        setSettings(savedSettings);
        await refreshStorage();
        const availableVoices = window.speechSynthesis?.getVoices?.() ?? [];
        setVoices(availableVoices.filter(voice => voice.lang.toLowerCase().startsWith('en')) as VoiceOption[]);
        if (window.speechSynthesis) {
          window.speechSynthesis.onvoiceschanged = () => {
            setVoices((window.speechSynthesis.getVoices() ?? []).filter(voice => voice.lang.toLowerCase().startsWith('en')) as VoiceOption[]);
          };
        }
        if (savedSettings.lastBookId && rows.some(book => book.id === savedSettings.lastBookId)) {
          // Keep the library as the landing screen; Resume is explicit.
        }
      } catch (error) {
        notify(error instanceof Error ? error.message : 'Could not load your local library.');
      }
    })();
    return () => { cancelled = true; if (window.speechSynthesis) window.speechSynthesis.onvoiceschanged = null; };
  }, [notify, refreshStorage]);

  useEffect(() => { currentBookRef.current = activeBook; }, [activeBook]);
  useEffect(() => { pagesRef.current = pages; }, [pages]);
  useEffect(() => { playbackStateRef.current = playback; }, [playback]);
  useEffect(() => { speechRateRef.current = activeBook?.playbackRate ?? settings?.defaultRate ?? 1; }, [activeBook?.playbackRate, settings?.defaultRate]);

  useEffect(() => {
    if (playback !== 'playing') return;
    const interval = window.setInterval(() => {
      void addListeningTime(15).then(setSettings).catch(() => undefined);
    }, 15000);
    return () => window.clearInterval(interval);
  }, [playback]);

  useEffect(() => {
    if (playback === 'playing' && sleepMinutes > 0) setSleepRemaining(sleepMinutes * 60);
  }, [playback, sleepMinutes]);

  useEffect(() => {
    if (playback !== 'playing' || sleepRemaining <= 0) return;
    const interval = window.setInterval(() => setSleepRemaining(value => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(interval);
  }, [playback, sleepRemaining > 0]);

  useEffect(() => {
    if (playback === 'playing' && sleepMinutes > 0 && sleepRemaining === 0) {
      stopPlayback();
      setSleepMinutes(0);
      notify('Sleep timer finished. Playback stopped.');
    }
  }, [playback, sleepMinutes, sleepRemaining, stopPlayback, notify]);

  const filteredBooks = useMemo(() => books.filter(book =>
    `${book.title} ${book.author}`.toLowerCase().includes(search.toLowerCase())
  ), [books, search]);
  const continueBook = useMemo(() => books.find(book => !book.completed && book.progressPage > 1 || (!book.completed && book.progressSegment > 0)) ?? books[0], [books]);
  const activePage = pages[currentPage - 1];

  const openBook = useCallback(async (book: BookMeta, resume = true) => {
    try {
      stopPlayback();
      const [storedPages, latestBook, marks, updatedSettings] = await Promise.all([
        getPages(book.id), getBook(book.id), getBookmarks(book.id), getSettings()
      ]);
      if (!storedPages.length) throw new Error('This book has no extracted text. It may need OCR or a fresh import.');
      const selected = latestBook ?? book;
      setActiveBook(selected);
      setPages(storedPages);
      setChapters(detectChapters(storedPages));
      setBookmarks(marks);
      const page = resume && !selected.completed ? Math.min(selected.pageCount, Math.max(1, selected.progressPage)) : 1;
      const segment = resume && !selected.completed ? Math.max(0, selected.progressSegment) : 0;
      setCurrentPage(page);
      setCurrentSegment(segment);
      setCurrentSentence(storedPages[page - 1]?.segments[segment] ?? '');
      setSelectedChapter(Math.max(0, detectChapters(storedPages).findIndex(chapter => page >= chapter.startPage && page <= chapter.endPage)));
      setPlaybackMode('book');
      setReaderPanel('text');
      setShowSleepTimer(false);
      setView('reader');
      const nextSettings = { ...updatedSettings, lastBookId: book.id };
      setSettings(nextSettings);
      void saveSettings(nextSettings);
      const nextBook = { ...selected, lastOpenedAt: Date.now() };
      setActiveBook(nextBook);
      await saveBook(nextBook);
      await refreshBooks();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not open this book.');
    }
  }, [notify, refreshBooks, stopPlayback]);

  const speakPosition = useCallback((pageIndex: number, segmentIndex: number) => {
    const book = currentBookRef.current;
    const page = pagesRef.current[pageIndex];
    if (!book || !page) {
      playbackStateRef.current = 'stopped';
      setPlayback('stopped');
      return;
    }
    if (segmentIndex >= page.segments.length) {
      if (pageIndex >= queueEndPageRef.current) {
        playbackStateRef.current = 'stopped';
        setPlayback('stopped');
        if (wholeBookPlaybackRef.current) {
          void saveProgress(book.id, book.pageCount, 0, true).then(refreshBooks).catch(() => undefined);
          notify('You finished this book. Congratulations!');
        }
        return;
      }
      speakPosition(pageIndex + 1, 0);
      return;
    }
    const sentence = page.segments[segmentIndex];
    if (!sentence) {
      speakPosition(pageIndex + 1, 0);
      return;
    }
    setCurrentPage(pageIndex + 1);
    setCurrentSegment(segmentIndex);
    setCurrentSentence(sentence);
    void saveProgress(book.id, pageIndex + 1, segmentIndex, false).then(refreshBooks).catch(() => undefined);

    const utterance = new SpeechSynthesisUtterance(sentence);
    utterance.lang = activeVoiceRef.current?.lang || 'en-US';
    utterance.rate = speechRateRef.current;
    if (activeVoiceRef.current) utterance.voice = activeVoiceRef.current;
    utterance.onend = () => {
      if (playbackStateRef.current !== 'playing') return;
      const nextSegment = segmentIndex + 1;
      if (nextSegment < page.segments.length) {
        speakPosition(pageIndex, nextSegment);
      } else if (pageIndex < queueEndPageRef.current) {
        speakPosition(pageIndex + 1, 0);
      } else {
        playbackStateRef.current = 'stopped';
        setPlayback('stopped');
        if (wholeBookPlaybackRef.current) {
          void saveProgress(book.id, book.pageCount, 0, true).then(refreshBooks).catch(() => undefined);
          notify('You finished this book. Congratulations!');
        }
      }
    };
    utterance.onerror = event => {
      if (event.error === 'canceled' || event.error === 'interrupted') return;
      playbackStateRef.current = 'paused';
      setPlayback('paused');
      notify(`Speech playback stopped: ${event.error}. Try another installed voice.`);
    };
    window.speechSynthesis.speak(utterance);
  }, [notify, refreshBooks]);

  const startPlayback = useCallback((mode: ReadingMode, pageNumber?: number, segmentIndex?: number, chapterIndex?: number) => {
    if (!activeBook || !pages.length) return;
    if (!('speechSynthesis' in window)) {
      notify('This browser does not provide speech synthesis. Try an updated Chrome, Edge, or Safari browser.');
      return;
    }
    if (!pages.some(page => page.segments.length > 0)) {
      notify('No readable text is available in this PDF.');
      return;
    }
    const startingPage = Math.max(1, pageNumber ?? currentPage);
    const startingSegment = Math.max(0, segmentIndex ?? currentSegment);
    let endPage = activeBook.pageCount;
    let firstPage = startingPage;
    if (mode === 'page') endPage = firstPage;
    if (mode === 'chapter') {
      const chapter = chapters[chapterIndex ?? selectedChapter];
      if (chapter) {
        firstPage = chapter.startPage;
        endPage = chapter.endPage;
      }
    }
    if (mode === 'book' && activeBook.completed && pageNumber === undefined) {
      firstPage = 1;
    }
    queueEndPageRef.current = endPage - 1;
    const startPageIndex = Math.min(pages.length - 1, firstPage - 1);
    const startSeg = mode === 'chapter' ? 0 : (firstPage === startingPage ? startingSegment : 0);
    if (mode === 'book' && activeBook.completed && pageNumber === undefined) setCurrentSegment(0);
    if (!pages[startPageIndex]?.segments.length) {
      const nextPage = pages.findIndex((page, index) => index >= startPageIndex && index <= endPage - 1 && page.segments.length > 0);
      if (nextPage < 0) { notify('There is no selectable text in this section.'); return; }
      firstPage = nextPage + 1;
    }
    if (mode === 'chapter') setSelectedChapter(chapterIndex ?? selectedChapter);
    setPlaybackMode(mode);
    wholeBookPlaybackRef.current = mode === 'book';
    playbackStateRef.current = 'playing';
    setPlayback('playing');
    window.speechSynthesis.cancel();
    const voice = voices.find(item => item.name === activeBook.voiceName) ?? voices.find(item => item.name === settings?.preferredVoice) ?? voices.find(item => item.localService === true && item.lang.toLowerCase().startsWith('en')) ?? voices.find(item => item.localService !== false && item.lang.toLowerCase().startsWith('en')) ?? null;
    if (!voice) { notify('No on-device English voice is available. Install an English voice pack in your device settings, then reopen PageVoice.'); playbackStateRef.current = 'stopped'; setPlayback('stopped'); return; }
    activeVoiceRef.current = voice;
    speakPosition(firstPage - 1, firstPage === startingPage && mode !== 'chapter' ? startSeg : 0);
  }, [activeBook, pages, currentPage, currentSegment, chapters, selectedChapter, voices, speakPosition, notify, settings?.preferredVoice]);

  const pausePlayback = useCallback(() => {
    if (playbackStateRef.current !== 'playing') return;
    playbackStateRef.current = 'paused';
    setPlayback('paused');
    window.speechSynthesis.pause();
  }, []);

  const resumePlayback = useCallback(() => {
    if (playbackStateRef.current !== 'paused') return;
    playbackStateRef.current = 'playing';
    setPlayback('playing');
    window.speechSynthesis.resume();
  }, []);

  const moveSentence = useCallback((direction: -1 | 1) => {
    if (!activeBook || !pages.length) return;
    let nextPage = currentPage - 1;
    let nextSegment = currentSegment + direction;
    if (nextSegment < 0) {
      nextPage -= 1;
      while (nextPage >= 0 && pages[nextPage].segments.length === 0) nextPage -= 1;
      if (nextPage < 0) { nextPage = 0; nextSegment = 0; }
      else nextSegment = Math.max(0, pages[nextPage].segments.length - 1);
    } else if (nextSegment >= (pages[nextPage]?.segments.length ?? 0)) {
      nextPage += 1;
      while (nextPage < pages.length && pages[nextPage].segments.length === 0) nextPage += 1;
      if (nextPage >= pages.length) { nextPage = pages.length - 1; nextSegment = Math.max(0, pages[nextPage].segments.length - 1); }
      else nextSegment = 0;
    }
    const next = pages[nextPage]?.segments[nextSegment];
    setCurrentPage(nextPage + 1);
    setCurrentSegment(nextSegment);
    setCurrentSentence(next ?? '');
    if (playbackStateRef.current === 'playing') startPlayback('book', nextPage + 1, nextSegment);
    else void saveProgress(activeBook.id, nextPage + 1, nextSegment).then(refreshBooks);
  }, [activeBook, pages, currentPage, currentSegment, startPlayback, refreshBooks]);

  const handleImport = useCallback(async (file?: File) => {
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      notify('Please choose a PDF file.');
      return;
    }
    const maximum = 400 * 1024 * 1024;
    if (file.size > maximum) {
      notify('This first version supports PDF files up to 400 MB.');
      return;
    }
    try {
      const estimate = await getStorageEstimate();
      if (estimate.quota && estimate.usage !== undefined && file.size > estimate.quota - estimate.usage) {
        notify('There may not be enough browser storage for this PDF. Free up space or use a smaller file.');
        return;
      }
      if (file.size > 150 * 1024 * 1024) {
        const proceed = window.confirm(`This PDF is ${formatBytes(file.size)}. Large files can use substantial memory on mobile devices. Continue importing?`);
        if (!proceed) return;
      }
      setImportStatus({ active: true, message: 'Preparing your PDF…', progress: 0 });
      await requestPersistentStorage();
      const parsed = await extractPdf(file, (page, total) => {
        const progress = Math.round((page / total) * 100);
        setImportStatus({ active: true, message: `Extracting text · page ${page} of ${total}`, progress });
      });
      const { book, pages: parsedPages } = createBookRecord(parsed, file);
      setImportStatus({ active: true, message: 'Saving your book on this device…', progress: 100 });
      await saveImportedBook(book, file, parsedPages);
      await refreshBooks();
      await refreshStorage();
      setImportStatus({ active: false, message: '', progress: 0 });
      notify(`“${book.title}” was added to your library.`);
      void openBook(book, false);
    } catch (error) {
      setImportStatus({ active: false, message: '', progress: 0 });
      notify(error instanceof Error ? error.message : 'Could not import this PDF.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }, [notify, refreshBooks, refreshStorage, openBook]);

  const chooseVoice = async (voiceName: string) => {
    if (!(view === 'reader' && activeBook)) {
      const nextSettings = { ...(settings ?? await getSettings()), preferredVoice: voiceName };
      setSettings(nextSettings);
      await saveSettings(nextSettings);
      return;
    }
    const updated = { ...activeBook, voiceName };
    setActiveBook(updated);
    await saveBook(updated);
    activeVoiceRef.current = voices.find(voice => voice.name === voiceName) ?? null;
    notify('Voice preference saved for this book.');
  };

  const updateRate = async (rate: number) => {
    if (activeBook) {
      const updated = { ...activeBook, playbackRate: rate };
      setActiveBook(updated);
      await saveBook(updated);
    } else if (settings) {
      const updated = { ...settings, defaultRate: rate };
      setSettings(updated);
      await saveSettings(updated);
    }
    speechRateRef.current = rate;
  };

  const bookmarkCurrentPosition = async () => {
    if (!activeBook) return;
    const sentence = pages[currentPage - 1]?.segments[currentSegment] ?? '';
    const mark = await addBookmark(activeBook.id, currentPage, currentSegment, sentence.slice(0, 74) || `Page ${currentPage}`);
    setBookmarks(existing => [...existing, mark]);
    notify('Bookmark saved.');
  };

  const goToBookmark = (mark: BookBookmark) => {
    stopPlayback();
    setCurrentPage(mark.pageNumber);
    setCurrentSegment(mark.segmentIndex);
    setCurrentSentence(pages[mark.pageNumber - 1]?.segments[mark.segmentIndex] ?? '');
    setReaderPanel('text');
    setShowSleepTimer(false);
    if (activeBook) void saveProgress(activeBook.id, mark.pageNumber, mark.segmentIndex).then(refreshBooks);
  };

  const onDeleteBook = async (book: BookMeta) => {
    const confirmed = window.confirm(`Remove “${book.title}” and its saved progress from this device?`);
    if (!confirmed) return;
    await deleteBook(book.id);
    if (activeBook?.id === book.id) {
      stopPlayback(); setActiveBook(null); setPages([]); setView('library');
    }
    await refreshBooks(); await refreshStorage();
    notify('Book removed from this device.');
  };

  const openOriginalPdf = async () => {
    if (!activeBook) return;
    const blob = await getDocument(activeBook.id);
    if (!blob) { notify('Original PDF is missing from this device.'); return; }
    const url = URL.createObjectURL(blob);
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    if (!opened) notify('Your browser blocked the PDF tab. Use Export PDF instead.');
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  const startResume = (book: BookMeta) => void openBook(book, true);

  const currentPositionPercent = activeBook
    ? Math.min(100, Math.round((pages.slice(0, currentPage - 1).reduce((sum, page) => sum + page.segments.length, 0) + currentSegment) / Math.max(1, activeBook.totalSegments) * 100))
    : 0;
  const selectedVoice = activeBook?.voiceName || settings?.preferredVoice || '';
  const selectedRate = activeBook?.playbackRate ?? settings?.defaultRate ?? 1;

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="brand-button" onClick={() => { stopPlayback(); setView('library'); }} aria-label="PageVoice home">
          <span className="brand-mark"><AudioLines size={19} /></span>
          <span className="brand-name">Page<span>Voice</span></span>
        </button>
        <nav className="top-nav" aria-label="Main navigation">
          <button className={view === 'library' ? 'nav-button active' : 'nav-button'} onClick={() => setView('library')}><Library size={16} /> Library</button>
          <button className={view === 'settings' ? 'nav-button active' : 'nav-button'} onClick={() => { stopPlayback(); setView('settings'); }}><Settings size={16} /> Settings</button>
        </nav>
        <div className="topbar-right">
          <span className="offline-indicator"><span /> Offline-ready</span>
          <button className="icon-button top-upload" onClick={() => fileInputRef.current?.click()} aria-label="Import PDF"><Plus size={19} /></button>
          <input ref={fileInputRef} type="file" accept="application/pdf,.pdf" hidden onChange={event => void handleImport(event.target.files?.[0])} />
        </div>
      </header>

      <main className="main-content">
        {view === 'library' && (
          <>
            <section className="welcome-row">
              <div>
                <div className="eyebrow">YOUR PERSONAL AUDIO LIBRARY</div>
                <h1>Your next chapter<br className="mobile-break" /> starts here.</h1>
                <p className="welcome-copy">A quieter way to read. Your books, your pace, your device.</p>
              </div>
              <button className="button button-primary import-main" onClick={() => fileInputRef.current?.click()}><Upload size={17} /> Import PDF</button>
            </section>

            {continueBook && (
              <section className="continue-card">
                <div className="continue-book-cover"><BookCover book={continueBook} compact /></div>
                <div className="continue-details">
                  <div className="eyebrow">PICK UP WHERE YOU LEFT OFF</div>
                  <h2>{continueBook.title}</h2>
                  <p>{continueBook.author} <span className="dot-separator">·</span> Page {continueBook.progressPage} of {continueBook.pageCount}</p>
                  <div className="continue-progress"><ProgressBar value={progressPercent(continueBook)} /><span>{progressPercent(continueBook)}%</span></div>
                  <button className="button button-primary resume-button" onClick={() => startResume(continueBook)}><Play size={15} fill="currentColor" /> {continueBook.completed ? 'Listen again' : 'Resume listening'}</button>
                </div>
                <div className="continue-decoration"><Headphones size={86} strokeWidth={0.75} /></div>
              </section>
            )}

            <section className="library-section">
              <div className="section-heading">
                <div><div className="eyebrow">THE COLLECTION</div><h2>My bookshelf <span className="count-pill">{books.length}</span></h2></div>
                <div className="library-tools">
                  <div className="search-field"><Search size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search books" aria-label="Search books" /><kbd>⌘ K</kbd></div>
                  <button className="icon-button filter-button" title="Filter options are planned for a future update"><SlidersHorizontal size={17} /></button>
                </div>
              </div>
              {books.length === 0 ? <EmptyLibrary onImport={() => fileInputRef.current?.click()} /> : filteredBooks.length === 0 ? (
                <div className="no-results"><Search size={22} /><p>No books match “{search}”.</p></div>
              ) : (
                <div className="book-grid">
                  {filteredBooks.map(book => (
                    <article className="book-card" key={book.id}>
                      <button className="book-open-button" onClick={() => startResume(book)} aria-label={`Open ${book.title}`}>
                        <BookCover book={book} />
                        <div className="book-card-meta"><h3>{book.title}</h3><p>{book.author}</p><div className="book-progress-row"><ProgressBar value={progressPercent(book)} /><span>{progressPercent(book)}%</span></div></div>
                      </button>
                      <button className="book-more icon-button" onClick={() => onDeleteBook(book)} aria-label={`Remove ${book.title}`}><MoreHorizontal size={18} /></button>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="stats-row">
              <div className="stat-card"><span className="stat-icon"><BookOpen size={17} /></span><div><strong>{books.length}</strong><span>Books in library</span></div></div>
              <div className="stat-card"><span className="stat-icon"><Headphones size={17} /></span><div><strong>{formatTime(settings?.totalListeningSeconds ?? 0)}</strong><span>Total listening time</span></div></div>
              <div className="stat-card"><span className="stat-icon"><HardDrive size={17} /></span><div><strong>{formatBytes(storage.usage ?? books.reduce((sum, book) => sum + book.sizeBytes, 0))}</strong><span>Local storage used</span></div></div>
            </section>
          </>
        )}

        {view === 'reader' && activeBook && (
          <section className="reader-screen">
            <div className="reader-heading">
              <button className="back-button" onClick={() => { stopPlayback(); setView('library'); void refreshBooks(); }}><ArrowLeft size={17} /> <span>Library</span></button>
              <div className="reader-title-block"><div className="eyebrow">NOW READING</div><h1>{activeBook.title}</h1><p>{activeBook.author}</p></div>
              <div className="reader-heading-actions">
                <button className="icon-button" onClick={bookmarkCurrentPosition} title="Bookmark this sentence"><Bookmark size={17} /></button>
                <button className="icon-button" onClick={openOriginalPdf} title="Open original PDF"><FileText size={17} /></button>
                <button className="icon-button" onClick={() => void exportBookPdf(activeBook.id)} title="Export original PDF"><Download size={17} /></button>
              </div>
            </div>

            <div className="reader-progress-line"><ProgressBar value={currentPositionPercent} /><div className="reader-progress-meta"><span>{currentPositionPercent}% listened</span><span>Page {currentPage} of {activeBook.pageCount}</span></div></div>

            <div className="reader-toolbar">
              <div className="reader-toolbar-left">
                <div className="mode-select-wrap"><ListMusic size={16} /><select value={playbackMode} onChange={event => setPlaybackMode(event.target.value as ReadingMode)} aria-label="Playback mode"><option value="book">Entire book</option><option value="page">This page</option><option value="chapter">Chapter</option></select><ChevronDown size={14} /></div>
                {playbackMode === 'chapter' && <div className="chapter-select-wrap"><select value={selectedChapter} onChange={event => setSelectedChapter(Number(event.target.value))} aria-label="Choose chapter">{chapters.map((chapter, index) => <option value={index} key={`${chapter.title}-${index}`}>{chapter.title}</option>)}</select><ChevronDown size={14} /></div>}
              </div>
              <div className="reader-toolbar-right">
                <button className="text-button" onClick={() => setReaderPanel(readerPanel === 'bookmarks' ? 'text' : 'bookmarks')}><Bookmark size={15} /> Bookmarks <span>{bookmarks.length}</span></button>
                <button className="text-button" onClick={() => setShowSleepTimer(true)}><Clock3 size={15} /> Sleep timer</button>
              </div>
            </div>

            <div className="reader-body">
              <div className="reader-page-card">
                <div className="page-card-top"><div><span className="eyebrow">PAGE {String(currentPage).padStart(2, '0')}</span><span className="page-subtitle">Extracted text</span></div><div className="page-arrows"><button className="icon-button small" onClick={() => { stopPlayback(); setCurrentPage(Math.max(1, currentPage - 1)); setCurrentSegment(0); setCurrentSentence(pages[Math.max(0, currentPage - 2)]?.segments[0] ?? ''); }} disabled={currentPage <= 1}><ChevronLeft size={17} /></button><button className="icon-button small" onClick={() => { stopPlayback(); setCurrentPage(Math.min(activeBook.pageCount, currentPage + 1)); setCurrentSegment(0); setCurrentSentence(pages[Math.min(pages.length - 1, currentPage)]?.segments[0] ?? ''); }} disabled={currentPage >= activeBook.pageCount}><ChevronRight size={17} /></button></div></div>
                {readerPanel === 'text' ? <ReaderText page={activePage} activeSegment={currentSegment} onChooseSegment={index => { stopPlayback(); setCurrentSegment(index); setCurrentSentence(activePage?.segments[index] ?? ''); if (activeBook) void saveProgress(activeBook.id, currentPage, index).then(refreshBooks); }} /> : (
                  <div className="bookmark-list">
                    {bookmarks.length === 0 ? <p className="reader-text-empty">No bookmarks yet. Tap the bookmark icon beside the book title to save a sentence.</p> : bookmarks.map(mark => <div className="bookmark-row" key={mark.id}><button onClick={() => goToBookmark(mark)}><Bookmark size={15} /><span><strong>{mark.label}</strong><small>Page {mark.pageNumber}, sentence {mark.segmentIndex + 1}</small></span></button><button className="icon-button small" onClick={async () => { await removeBookmark(mark.id); setBookmarks(old => old.filter(item => item.id !== mark.id)); }} aria-label="Delete bookmark"><Trash2 size={14} /></button></div>)}
                  </div>
                )}
                <div className="page-card-footer"><span>{activePage?.segments.length ?? 0} sentences on this page</span><span>Tap a sentence to start there</span></div>
              </div>
              <aside className="now-playing-card">
                <div className="now-playing-art"><div className="sound-bars"><i/><i/><i/><i/><i/><i/><i/><i/><i/></div><Headphones size={35} strokeWidth={1.1} /></div>
                <div className="eyebrow">CURRENTLY SPEAKING</div>
                <p className="current-sentence">{currentSentence || 'Choose a sentence or press play to begin listening.'}</p>
                <div className="now-playing-details"><span><Volume2 size={14} /> English narration</span><span>{selectedRate.toFixed(2).replace(/0$/, '')}× speed</span></div>
                <button className="button button-secondary full-width" onClick={() => activeBook && void exportBookPdf(activeBook.id)}><Download size={16} /> Save original PDF</button>
                <div className="reader-note"><ShieldCheck size={15} /><span>Your document and progress stay in this device's local storage.</span></div>
              </aside>
            </div>
          </section>
        )}

        {view === 'settings' && (
          <section className="settings-screen">
            <div className="eyebrow">MAKE IT YOURS</div><h1>Settings</h1><p className="settings-intro">Control narration, manage your local library, and keep your listening data safe.</p>
            <div className="settings-grid">
              <div className="settings-card">
                <div className="settings-card-heading"><span className="settings-card-icon"><AudioLines size={18} /></span><div><h2>Voice & narration</h2><p>English voices available on this device.</p></div></div>
                <label className="field-label" htmlFor="default-voice">Preferred voice</label>
                <select id="default-voice" className="settings-select" value={settings?.preferredVoice ?? ''} onChange={event => void chooseVoice(event.target.value)}><option value="">Automatic · best local English voice</option>{voices.map(voice => <option key={`${voice.name}-${voice.lang}`} value={voice.name}>{voice.name} · {voice.localService ? 'On-device' : 'May use network'}</option>)}</select>
                <p className="field-help">Choose voices marked “On-device” for offline listening. The available voices depend on your phone or computer's installed language packs.</p>
                <label className="field-label" htmlFor="default-rate">Default speed <strong>{(settings?.defaultRate ?? 1).toFixed(2).replace(/0$/, '')}×</strong></label>
                <input id="default-rate" className="range-input" type="range" min="0.5" max="2.5" step="0.05" value={settings?.defaultRate ?? 1} onChange={event => { if (!settings) return; const next: AppSettings = { ...settings, defaultRate: Number(event.target.value) }; setSettings(next); void saveSettings(next); }} />
                <div className="range-labels"><span>0.5× Slower</span><span>2.5× Faster</span></div>
              </div>

              <div className="settings-card">
                <div className="settings-card-heading"><span className="settings-card-icon"><HardDrive size={18} /></span><div><h2>Local storage</h2><p>Your PDF collection is kept on this device.</p></div></div>
                <div className="storage-numbers"><strong>{formatBytes(storage.usage ?? 0)}</strong><span>used</span><span className="storage-divider">/</span><strong>{formatBytes(storage.quota ?? 0)}</strong><span>estimated quota</span></div>
                <ProgressBar value={storage.quota ? Math.min(100, ((storage.usage ?? 0) / storage.quota) * 100) : 0} />
                <div className="storage-status"><span className={storage.persistent ? 'status-dot status-good' : 'status-dot'} />{storage.persistent ? 'Persistent storage granted' : 'Persistent storage not confirmed'}</div>
                <button className="button button-secondary full-width" onClick={async () => { const granted = await requestPersistentStorage(); await refreshStorage(); notify(granted ? 'The browser granted persistent storage.' : 'The browser did not grant persistent storage. Export backups regularly.'); }}><ShieldCheck size={16} /> Protect local library</button>
                <p className="field-help">Browser storage can still be cleared manually in browser settings. Keep a separate copy of important PDFs.</p>
              </div>

              <div className="settings-card">
                <div className="settings-card-heading"><span className="settings-card-icon"><Clock3 size={18} /></span><div><h2>Listening activity</h2><p>Your personal listening statistics.</p></div></div>
                <div className="activity-stats"><div><strong>{formatTime(settings?.todayListeningSeconds ?? 0)}</strong><span>Today</span></div><div><strong>{formatTime(settings?.totalListeningSeconds ?? 0)}</strong><span>All time</span></div><div><strong>{settings?.dailyGoalMinutes ?? 30} min</strong><span>Daily goal</span></div></div>
                <label className="field-label" htmlFor="daily-goal">Daily listening goal</label>
                <select id="daily-goal" className="settings-select" value={settings?.dailyGoalMinutes ?? 30} onChange={event => { if (!settings) return; const next: AppSettings = { ...settings, dailyGoalMinutes: Number(event.target.value) }; setSettings(next); void saveSettings(next); }}><option value="10">10 minutes</option><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="45">45 minutes</option><option value="60">1 hour</option><option value="90">1 hour 30 minutes</option></select>
              </div>

              <div className="settings-card">
                <div className="settings-card-heading"><span className="settings-card-icon"><Download size={18} /></span><div><h2>Backup & transfer</h2><p>Move your progress to another device.</p></div></div>
                <div className="backup-info"><strong>Progress backup</strong><p>Export your book list, bookmarks, reading positions, and settings as a JSON file. PDFs are exported separately from each book.</p></div>
                <button className="button button-secondary full-width" onClick={() => void exportProgressJson().then(() => notify('Progress backup exported.')).catch(() => notify('Could not export progress backup.'))}><Download size={16} /> Export progress backup</button>
                <button className="button button-secondary full-width backup-restore-button" onClick={() => progressInputRef.current?.click()}><Upload size={16} /> Restore progress backup</button>
                <input ref={progressInputRef} type="file" accept="application/json,.json" hidden onChange={async event => { const file = event.target.files?.[0]; if (!file) return; try { const result = await importProgressJson(file); const [nextBooks, nextSettings] = await Promise.all([refreshBooks(), getSettings()]); setSettings(nextSettings); if (activeBook) { const updatedBook = nextBooks.find(book => book.id === activeBook.id); if (updatedBook) setActiveBook(updatedBook); setBookmarks(await getBookmarks(activeBook.id)); } await refreshStorage(); notify(`Restored ${result.restoredBooks} book positions and ${result.restoredBookmarks} bookmarks. ${result.skippedBooks} books did not match this device's library.`); } catch (error) { notify(error instanceof Error ? error.message : 'Could not restore this backup.'); } finally { event.target.value = ''; } }} />
                <p className="field-help">Import the PDFs on this device first. Restore matches books by their original filename and file size. This backup does not contain the PDF files.</p>
              </div>
            </div>
            <div className="privacy-strip"><ShieldCheck size={18} /><div><strong>Private by design</strong><span>PageVoice does not upload your PDFs or reading history to a server. GitHub only hosts the application files.</span></div></div>
            <div className="version-note">PAGEVOICE PREVIEW · VERSION 0.1.0</div>
          </section>
        )}
      </main>

      {view === 'reader' && activeBook && (
        <div className="audio-dock">
          <div className="dock-book"><BookCover book={activeBook} compact /><div><strong>{activeBook.title}</strong><span>Page {currentPage} · Sentence {currentSegment + 1}</span></div></div>
          <div className="dock-controls">
            <div className="dock-buttons"><button className="icon-button dock-skip" onClick={() => moveSentence(-1)} title="Previous sentence"><SkipBack size={18} /></button>{playback === 'playing' ? <button className="play-button" onClick={pausePlayback} aria-label="Pause"><Pause size={20} fill="currentColor" /></button> : playback === 'paused' ? <button className="play-button" onClick={resumePlayback} aria-label="Resume"><Play size={20} fill="currentColor" /></button> : <button className="play-button" onClick={() => startPlayback(playbackMode)} aria-label="Play"><Play size={20} fill="currentColor" /></button>}<button className="icon-button dock-skip" onClick={() => moveSentence(1)} title="Next sentence"><SkipForward size={18} /></button></div>
            <div className="dock-progress"><ProgressBar value={currentPositionPercent} /><div><span>{playback === 'playing' ? 'PLAYING' : playback === 'paused' ? 'PAUSED' : 'READY TO LISTEN'}</span><span>{currentPositionPercent}%</span></div></div>
          </div>
          <div className="dock-settings"><label className="sr-only" htmlFor="dock-rate">Playback speed</label><select id="dock-rate" value={selectedRate} onChange={event => void updateRate(Number(event.target.value))}>{[0.5, 0.65, 0.75, 0.85, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.25, 2.5].map(rate => <option value={rate} key={rate}>{rate}×</option>)}</select><button className="icon-button" title="Stop playback" onClick={stopPlayback}><X size={17} /></button></div>
        </div>
      )}

      {importStatus.active && (
        <div className="modal-backdrop"><div className="progress-modal"><div className="modal-icon"><FileText size={22} /></div><h2>Adding your book</h2><p>{importStatus.message}</p><ProgressBar value={importStatus.progress} /><span className="modal-percent">{importStatus.progress}%</span><small>Keep this tab open while the PDF is being processed.</small></div></div>
      )}

      {showSleepTimer && (
        <div className="modal-backdrop" onClick={() => setShowSleepTimer(false)}><div className="sleep-modal" onClick={event => event.stopPropagation()}><div className="modal-header"><div><div className="eyebrow">A LITTLE QUIET TIME</div><h2>Sleep timer</h2></div><button className="icon-button" onClick={() => setShowSleepTimer(false)}><X size={18} /></button></div><p>Stop narration automatically after your chosen time.</p><div className="sleep-options">{[0, 15, 30, 45, 60].map(minutes => <button key={minutes} className={sleepMinutes === minutes ? 'sleep-option chosen' : 'sleep-option'} onClick={() => { setSleepMinutes(minutes); if (minutes === 0) setSleepRemaining(0); else if (playback === 'playing') setSleepRemaining(minutes * 60); }}>{minutes === 0 ? 'Off' : `${minutes} min`}</button>)}</div>{sleepRemaining > 0 && <div className="sleep-countdown">Timer running · {Math.floor(sleepRemaining / 60)}:{String(sleepRemaining % 60).padStart(2, '0')} remaining</div>}<button className="button button-primary full-width" onClick={() => { setShowSleepTimer(false); if (sleepMinutes > 0 && playback !== 'playing') notify('Sleep timer will start when you begin playback.'); else notify(sleepMinutes ? `Sleep timer set for ${sleepMinutes} minutes.` : 'Sleep timer turned off.'); }}>Done</button></div></div>
      )}

      {toast && <div className="toast-message"><Check size={16} /> {toast}</div>}
      <footer className="app-footer"><span>PAGEVOICE</span><span>Your books stay yours.</span></footer>
    </div>
  );
}
