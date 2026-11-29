export type ReadingMode = 'book' | 'page' | 'chapter';

export interface BookMeta {
  id: string;
  title: string;
  author: string;
  fileName: string;
  sizeBytes: number;
  pageCount: number;
  totalSegments: number;
  importedAt: number;
  lastOpenedAt: number;
  progressPage: number;
  progressSegment: number;
  completed: boolean;
  playbackRate: number;
  voiceName: string;
}

export interface PageRecord {
  bookId: string;
  pageNumber: number;
  text: string;
  segments: string[];
}

export interface Bookmark {
  id: string;
  bookId: string;
  pageNumber: number;
  segmentIndex: number;
  label: string;
  createdAt: number;
}

export interface AppSettings {
  id: 'main';
  defaultRate: number;
  preferredVoice: string;
  storageLocation: 'managed';
  lastBookId: string | null;
  dailyGoalMinutes: number;
  totalListeningSeconds: number;
  listeningDay: string;
  todayListeningSeconds: number;
}

export interface ChapterRange {
  title: string;
  startPage: number;
  endPage: number;
}
