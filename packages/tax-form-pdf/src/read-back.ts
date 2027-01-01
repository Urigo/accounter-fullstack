import { hasRtl, toVisual } from './bidi.js';
import type { FilledForm, FormBox } from './fill.js';

/** The part of pdf.js this needs. The caller passes it in, so the package does not depend on it */
export interface PdfReader {
  getDocument(source: { data: Uint8Array; verbosity?: number }): {
    promise: Promise<{
      numPages: number;
      getPage(number: number): Promise<{
        view: number[];
        getTextContent(): Promise<{ items: readonly object[] }>;
      }>;
    }>;
  };
}

/** A piece of text on a page, as it is seen: its characters from left to right */
export interface SeenText {
  page: number;
  text: string;
  /** From the page's left edge, and its baseline from the page's top edge */
  x: number;
  width: number;
  baseline: number;
}

type TextItem = { str: string; transform: number[]; width: number };

const isTextItem = (item: object): item is TextItem => 'str' in item;

/** Every piece of text of a PDF */
export async function readText(reader: PdfReader, pdf: Uint8Array): Promise<SeenText[]> {
  // pdf.js takes ownership of the bytes it is given
  const document = await reader.getDocument({ data: Uint8Array.from(pdf), verbosity: 0 }).promise;
  const seen: SeenText[] = [];
  for (let page = 1; page <= document.numPages; page += 1) {
    const content = await document.getPage(page);
    const height = content.view[3]!;
    for (const item of (await content.getTextContent()).items) {
      if (isTextItem(item) && item.str.trim() !== '') {
        seen.push({
          page,
          // pdf.js gives a Hebrew piece in reading order
          text: hasRtl(item.str) ? [...item.str].reverse().join('') : item.str,
          x: item.transform[4]!,
          width: item.width,
          baseline: height - item.transform[5]!,
        });
      }
    }
  }
  return seen;
}

/** The text of `filled` that `blank` does not have */
export function addedText(blank: readonly SeenText[], filled: readonly SeenText[]): SeenText[] {
  const key = ({ page, text, x, baseline }: SeenText) =>
    `${page}|${text}|${x.toFixed(1)}|${baseline.toFixed(1)}`;
  const known = new Map<string, number>();
  for (const text of blank) {
    known.set(key(text), (known.get(key(text)) ?? 0) + 1);
  }
  return filled.filter(text => {
    const left = known.get(key(text)) ?? 0;
    known.set(key(text), left - 1);
    return left <= 0;
  });
}

const TOLERANCE = 0.6;

const isInside = (text: SeenText, box: FormBox): boolean =>
  text.page === box.page &&
  text.x >= box.x0 - TOLERANCE &&
  text.x + text.width <= box.x1 + TOLERANCE &&
  text.baseline >= box.top &&
  text.baseline <= box.bottom + TOLERANCE;

const withoutSpaces = (text: string): string => text.replaceAll(/\s/g, '');

/**
 * What the filled form says that it should not, or fails to say: reads the PDF's own text, takes
 * away what the blank form has, and compares the rest, box by box, with the values that were to be
 * filled in. An empty answer means that they are the same. Spaces are not compared.
 */
export async function findMismatches(
  reader: PdfReader,
  template: Uint8Array,
  { pdf, placed }: Pick<FilledForm, 'pdf' | 'placed'>,
): Promise<string[]> {
  const added = addedText(await readText(reader, template), await readText(reader, pdf));
  const mismatches: string[] = [];
  const claimed = new Set<SeenText>();
  for (const { ref, lines, box } of placed) {
    const inside = added.filter(seen => !claimed.has(seen) && isInside(seen, box));
    for (const seen of inside) {
      claimed.add(seen);
    }
    const shown = [...Map.groupBy(inside, seen => Math.round(seen.baseline))]
      .sort(([a], [b]) => a - b)
      .map(([, pieces]) =>
        [...pieces]
          .sort((a, b) => a.x - b.x)
          .map(piece => piece.text)
          .join(''),
      );
    const expected = lines.map(line => toVisual(line, hasRtl(line) ? 'rtl' : 'ltr'));
    if (withoutSpaces(shown.join('|')) !== withoutSpaces(expected.join('|'))) {
      mismatches.push(
        `${ref}: the form shows "${shown.join(' / ')}" instead of "${expected.join(' / ')}"`,
      );
    }
  }
  for (const seen of added) {
    if (!claimed.has(seen)) {
      mismatches.push(
        `page ${seen.page}: "${seen.text}" at ${seen.x.toFixed(0)},${seen.baseline.toFixed(0)} is in no box`,
      );
    }
  }
  return mismatches;
}
