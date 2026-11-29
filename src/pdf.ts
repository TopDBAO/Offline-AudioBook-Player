import * as pdfjs from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { BookMeta, ChapterRange, PageRecord } from './types';

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker;

function splitIntoSentences(text: string): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  if ('Segmenter' in Intl) {
    try {
      const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
      return Array.from(segmenter.segment(normalized), item => item.segment.trim()).filter(Boolean);
    } catch { /* fall through to the simple splitter */ }
  }
  return (normalized.match(/[^.!?]+(?:[.!?]+[”’\"')\]]*)?|[^.!?]+$/g) ?? [normalized])
    .map(part => part.trim()).filter(Boolean);
}

function cleanPdfPage(items: Array<{ str?: string; hasEOL?: boolean }>): string {
  let output = '';
  for (const item of items) {
    const value = item.str ?? '';
    if (!value) continue;
    output += value;
    output += item.hasEOL ? '\n' : ' ';
  }
  return output
    .replace(/[\t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ ]{2,}/g, ' ')
    .trim();
}

export interface ParsedPdf {
  title: string;
  author: string;
  pageCount: number;
  pages: PageRecord[];
  totalSegments: number;
}

export async function extractPdf(file: File, onProgress: (page: number, total: number) => void): Promise<ParsedPdf> {
  const objectUrl = URL.createObjectURL(file);
  let pdf: pdfjs.PDFDocumentProxy | undefined;
  let task: pdfjs.PDFDocumentLoadingTask | undefined;
  try {
    task = pdfjs.getDocument({ url: objectUrl, useSystemFonts: true });
    pdf = await task.promise;
    const metadata = await pdf.getMetadata().catch(() => null);
    const info = metadata?.info as { Title?: string; Author?: string } | undefined;
    const pages: PageRecord[] = [];
    let totalSegments = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = cleanPdfPage(content.items as Array<{ str?: string; hasEOL?: boolean }>);
      const segments = splitIntoSentences(text);
      totalSegments += segments.length;
      pages.push({ bookId: '', pageNumber, text, segments });
      onProgress(pageNumber, pdf.numPages);
      page.cleanup();
    }
    if (totalSegments === 0) {
      throw new Error('No selectable text was found. This looks like a scanned or image-only PDF. Offline OCR is not included in this first build.');
    }
    return {
      title: (info?.Title?.trim() || file.name.replace(/\.pdf$/i, '')).slice(0, 160),
      author: info?.Author?.trim() || 'Unknown author',
      pageCount: pdf.numPages,
      pages,
      totalSegments
    };
  } finally {
    await task?.destroy().catch(() => undefined);
    URL.revokeObjectURL(objectUrl);
  }
}

export function detectChapters(pages: PageRecord[]): ChapterRange[] {
  const found: Array<{ title: string; page: number }> = [];
  const chapterPattern = /^\s*((?:chapter|part|book)\s+(?:[0-9ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)\b[^\n]{0,90}|prologue|epilogue|introduction|preface|afterword)\s*$/gim;
  pages.forEach(page => {
    const matches = page.text.matchAll(chapterPattern);
    for (const match of matches) {
      const title = match[1]?.replace(/\s+/g, ' ').trim();
      if (title && !found.some(item => item.title.toLowerCase() === title.toLowerCase() && item.page === page.pageNumber)) {
        found.push({ title, page: page.pageNumber });
      }
    }
  });
  if (found.length === 0) return [{ title: 'Entire book', startPage: 1, endPage: pages.length }];
  const unique = found.sort((a, b) => a.page - b.page);
  return unique.map((chapter, index) => ({
    title: chapter.title,
    startPage: chapter.page,
    endPage: (unique[index + 1]?.page ?? pages.length + 1) - 1
  }));
}

export function createBookRecord(parsed: ParsedPdf, file: File): { book: BookMeta; pages: PageRecord[] } {
  const id = crypto.randomUUID();
  const pages = parsed.pages.map(page => ({ ...page, bookId: id }));
  const book: BookMeta = {
    id,
    title: parsed.title,
    author: parsed.author,
    fileName: file.name,
    sizeBytes: file.size,
    pageCount: parsed.pageCount,
    totalSegments: parsed.totalSegments,
    importedAt: Date.now(),
    lastOpenedAt: Date.now(),
    progressPage: 1,
    progressSegment: 0,
    completed: false,
    playbackRate: 1,
    voiceName: ''
  };
  return { book, pages };
}
