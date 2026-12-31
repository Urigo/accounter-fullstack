import { PDFDocument, rgb, StandardFonts, type Color, type PDFFont, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {
  hasRtl,
  NOTO_SANS_HEBREW_BOLD,
  NOTO_SANS_HEBREW_REGULAR,
  toVisual,
  type TextDirection,
} from '@accounter/tax-form-pdf';

/** A4 in points. */
export const PAGE_WIDTH = 595.28;
export const PAGE_HEIGHT = 841.89;
export const MARGIN = 28;
const FOOTER_SPACE = 34;

export const COLORS = {
  ink: rgb(0.1, 0.12, 0.16),
  muted: rgb(0.38, 0.42, 0.48),
  brand: rgb(0.12, 0.23, 0.37),
  border: rgb(0.62, 0.67, 0.74),
  sectionFill: rgb(0.9, 0.93, 0.96),
  headerFill: rgb(0.83, 0.87, 0.92),
  zebra: rgb(0.97, 0.98, 0.99),
  white: rgb(1, 1, 1),
} as const;

export interface DocumentMeta {
  title: string;
  subject: string;
  keywords: string[];
  author?: string;
  /** Fixed in tests so output is reproducible. */
  creationDate?: Date;
}

export interface TextOptions {
  size?: number;
  bold?: boolean;
  align?: 'right' | 'left' | 'center';
  /** Paragraph direction. Default: `rtl` if the text has any Hebrew, otherwise `ltr`. */
  direction?: TextDirection;
  /** Shrink (down to 5pt), then cut with an ellipsis, to fit. */
  maxWidth?: number;
  color?: Color;
}

export interface FieldCell {
  label: string;
  value?: string;
  /** Official field code, shown in a small box at the cell's left. */
  code?: string;
  /** Relative width within the row. */
  width?: number;
  /** Renders a checkbox (ticked or not) before the label instead of a value. */
  checked?: boolean;
  valueAlign?: 'right' | 'left' | 'center';
  bold?: boolean;
}

export interface TableColumn {
  header: string;
  width: number;
  align?: 'right' | 'left' | 'center';
}

export type TableCell = string | { text: string; bold?: boolean };

export interface TableOptions {
  fontSize?: number;
  rowHeight?: number;
  /** Rows drawn bold with a shaded background after the body (totals). */
  footerRows?: TableCell[][];
  /** Text shown in a single row when `rows` is empty. */
  emptyText?: string;
}

/** A drawn piece of text, in logical order, for tests. A ticked box is `☒`, just before its label. */
export interface TraceEntry {
  page: number;
  text: string;
}

interface Segment {
  font: PDFFont;
  text: string;
  rtl: boolean;
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function isHebrewBlock(cp: number): boolean {
  return (cp >= 0x05_90 && cp <= 0x05_ff) || (cp >= 0xfb_1d && cp <= 0xfb_4f);
}

/**
 * A PDF form being drawn: fonts, a cursor that moves down the page, RTL-aware text and the layout
 * pieces every form shares (header, section bars, field grids, tables, checkboxes).
 *
 * Coordinates given to its methods are from the top-left corner; `y` is the cursor's distance from
 * the top of the page.
 */
export class FormPdf {
  y = MARGIN;
  readonly trace: TraceEntry[] = [];
  private page!: PDFPage;
  private readonly hebrewGlyphs: { hasGlyphForCodePoint(cp: number): boolean };
  private readonly latinCharset: Set<number>;
  /** Whether fontkit lays out a Hebrew string in reverse (it does: it shapes RTL runs). */
  private readonly layoutReversesRtl: boolean;
  private continuationTitle = '';
  readonly pdf: PDFDocument;
  private readonly fonts: {
    hebrew: PDFFont;
    hebrewBold: PDFFont;
    latin: PDFFont;
    latinBold: PDFFont;
  };

  private constructor(pdf: PDFDocument, fonts: FormPdf['fonts'], hebrewBytes: Uint8Array) {
    this.pdf = pdf;
    this.fonts = fonts;
    const face = fontkit.create(hebrewBytes as Buffer) as unknown as {
      hasGlyphForCodePoint(cp: number): boolean;
      glyphForCodePoint(cp: number): { id: number };
      layout(text: string): { glyphs: { id: number }[] };
    };
    this.hebrewGlyphs = face;
    this.layoutReversesRtl = face.layout('אב').glyphs[0].id === face.glyphForCodePoint(0x05_d1).id;
    this.latinCharset = new Set(fonts.latin.getCharacterSet());
    this.addPage();
  }

  static async create(meta: DocumentMeta): Promise<FormPdf> {
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    const hebrewBytes = base64ToBytes(NOTO_SANS_HEBREW_REGULAR);
    const [hebrew, hebrewBold, latin, latinBold] = await Promise.all([
      pdf.embedFont(hebrewBytes, { subset: true }),
      pdf.embedFont(base64ToBytes(NOTO_SANS_HEBREW_BOLD), { subset: true }),
      pdf.embedFont(StandardFonts.Helvetica),
      pdf.embedFont(StandardFonts.HelveticaBold),
    ]);
    const date = meta.creationDate ?? new Date();
    pdf.setTitle(meta.title);
    pdf.setSubject(meta.subject);
    pdf.setKeywords(meta.keywords);
    pdf.setAuthor(meta.author ?? '');
    pdf.setCreator('@accounter/israeli-payroll-forms');
    pdf.setProducer('@accounter/israeli-payroll-forms (pdf-lib)');
    pdf.setLanguage('he-IL');
    pdf.setCreationDate(date);
    pdf.setModificationDate(date);
    return new FormPdf(pdf, { hebrew, hebrewBold, latin, latinBold }, hebrewBytes);
  }

  get pageNumber(): number {
    return this.pdf.getPageCount();
  }

  /** The horizontal band the layout helpers draw in; narrowed by `columns`. */
  private band = { left: MARGIN, right: PAGE_WIDTH - MARGIN };

  get contentLeft(): number {
    return this.band.left;
  }

  get contentRight(): number {
    return this.band.right;
  }

  get contentWidth(): number {
    return this.band.right - this.band.left;
  }

  /**
   * Draws blocks side by side, the first on the right, each in its own column, then moves the cursor
   * below the tallest. `height` is reserved first so the columns start on the same page.
   */
  columns(height: number, blocks: (() => void)[], gap = 10): void {
    this.ensure(height);
    const top = this.y;
    const page = this.page;
    const outer = this.band;
    const width = (outer.right - outer.left - gap * (blocks.length - 1)) / blocks.length;
    let bottom = top;
    for (const [i, block] of blocks.entries()) {
      const right = outer.right - i * (width + gap);
      this.band = { left: right - width, right };
      this.page = page;
      this.y = top;
      block();
      bottom = Math.max(bottom, this.y);
    }
    this.band = outer;
    this.y = bottom;
  }

  /** Title repeated at the top of continuation pages. */
  setContinuationTitle(title: string): void {
    this.continuationTitle = title;
  }

  addPage(): void {
    this.page = this.pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.y = MARGIN;
    if (this.continuationTitle) {
      this.text(`${this.continuationTitle} (המשך)`, this.contentRight, this.y + 9, {
        size: 9,
        bold: true,
        color: COLORS.muted,
      });
      this.y += 18;
    }
  }

  /** Starts a new page unless `height` points still fit above the footer. */
  ensure(height: number): void {
    if (this.y + height > PAGE_HEIGHT - FOOTER_SPACE) this.addPage();
  }

  spacer(height: number): void {
    this.y += height;
  }

  private fontFor(char: string, bold: boolean): PDFFont | null {
    const cp = char.codePointAt(0)!;
    const hebrew = bold ? this.fonts.hebrewBold : this.fonts.hebrew;
    const latin = bold ? this.fonts.latinBold : this.fonts.latin;
    if (isHebrewBlock(cp)) return hebrew;
    if (char === ' ') return null;
    if (this.latinCharset.has(cp)) return latin;
    if (this.hebrewGlyphs.hasGlyphForCodePoint(cp)) return hebrew;
    return latin;
  }

  /** Splits visual-order text into runs drawn with one font each. */
  private segments(visual: string, bold: boolean): Segment[] {
    const segments: Segment[] = [];
    const latin = bold ? this.fonts.latinBold : this.fonts.latin;
    for (const rawChar of visual) {
      const font = this.fontFor(rawChar, bold);
      let char = rawChar;
      if (font === latin && !this.latinCharset.has(rawChar.codePointAt(0)!)) char = '?';
      const last = segments.at(-1);
      if (last && (font === null || font === last.font)) {
        last.text += char;
      } else {
        segments.push({ font: font ?? latin, text: char, rtl: false });
      }
    }
    for (const segment of segments) segment.rtl = hasRtl(segment.text);
    return segments;
  }

  private segmentsWidth(segments: Segment[], size: number): number {
    return segments.reduce(
      (sum, segment) => sum + segment.font.widthOfTextAtSize(segment.text, size),
      0,
    );
  }

  measure(text: string, size: number, bold = false): number {
    return this.segmentsWidth(this.segments(text, bold), size);
  }

  /**
   * Draws one line of text whose baseline is `baseline` points from the top. `x` is the right edge
   * for `align: 'right'` (the default), the left edge for `left`, the center for `center`.
   * Returns the width drawn.
   */
  text(text: string, x: number, baseline: number, options: TextOptions = {}): number {
    const clean = text.replace(/[\r\n\t]+/g, ' ');
    if (clean.trim() === '') return 0;
    const bold = options.bold ?? false;
    let size = options.size ?? 9;
    let logical = clean;
    const direction = options.direction ?? (hasRtl(clean) ? 'rtl' : 'ltr');
    let visual = toVisual(logical, direction);
    let segments = this.segments(visual, bold);
    let width = this.segmentsWidth(segments, size);
    if (options.maxWidth !== undefined && width > options.maxWidth) {
      size = Math.max(5, (size * options.maxWidth) / width);
      width = this.segmentsWidth(segments, size);
      while (width > options.maxWidth && logical.length > 1) {
        logical = Array.from(logical).slice(0, -2).join('') + '…';
        visual = toVisual(logical, direction);
        segments = this.segments(visual, bold);
        width = this.segmentsWidth(segments, size);
      }
    }
    const align = options.align ?? 'right';
    let cursor = align === 'right' ? x - width : align === 'center' ? x - width / 2 : x;
    const y = PAGE_HEIGHT - baseline;
    for (const segment of segments) {
      // fontkit shapes a Hebrew run right to left itself, so give it the run in logical order.
      const drawn =
        segment.rtl && this.layoutReversesRtl
          ? Array.from(segment.text).reverse().join('')
          : segment.text;
      this.page.drawText(drawn, {
        x: cursor,
        y,
        size,
        font: segment.font,
        color: options.color ?? COLORS.ink,
      });
      cursor += segment.font.widthOfTextAtSize(segment.text, size);
    }
    this.trace.push({ page: this.pageNumber, text: logical });
    return width;
  }

  rect(
    x: number,
    top: number,
    width: number,
    height: number,
    options: { fill?: Color; stroke?: Color; borderWidth?: number } = {},
  ): void {
    this.page.drawRectangle({
      x,
      y: PAGE_HEIGHT - top - height,
      width,
      height,
      color: options.fill,
      borderColor: options.stroke,
      borderWidth: options.stroke ? (options.borderWidth ?? 0.6) : 0,
    });
  }

  hline(x1: number, x2: number, top: number, color: Color = COLORS.border, thickness = 0.6): void {
    this.page.drawLine({
      start: { x: x1, y: PAGE_HEIGHT - top },
      end: { x: x2, y: PAGE_HEIGHT - top },
      thickness,
      color,
    });
  }

  /** A checkbox whose top-left corner is at (x, top). */
  checkbox(x: number, top: number, checked: boolean, size = 8): void {
    this.rect(x, top, size, size, { stroke: COLORS.ink, borderWidth: 0.7, fill: COLORS.white });
    if (checked) {
      this.trace.push({ page: this.pageNumber, text: '☒' });
      const pad = 1.6;
      const bottom = PAGE_HEIGHT - top - size;
      this.page.drawLine({
        start: { x: x + pad, y: bottom + pad },
        end: { x: x + size - pad, y: bottom + size - pad },
        thickness: 1.1,
        color: COLORS.ink,
      });
      this.page.drawLine({
        start: { x: x + pad, y: bottom + size - pad },
        end: { x: x + size - pad, y: bottom + pad },
        thickness: 1.1,
        color: COLORS.ink,
      });
    }
  }

  /** Form title block: form number on the left, titles on the right, a rule under them. */
  header(options: { formNumber: string; title: string; subtitle?: string; meta?: string[] }): void {
    const top = this.y;
    this.rect(this.contentLeft, top, 86, 40, { fill: COLORS.brand });
    this.text(options.formNumber, this.contentLeft + 43, top + 26, {
      size: 15,
      bold: true,
      align: 'center',
      color: COLORS.white,
      maxWidth: 80,
    });
    this.text(options.title, this.contentRight, top + 15, {
      size: 15,
      bold: true,
      color: COLORS.brand,
      maxWidth: this.contentWidth - 100,
    });
    if (options.subtitle) {
      this.text(options.subtitle, this.contentRight, top + 31, {
        size: 9.5,
        color: COLORS.muted,
        maxWidth: this.contentWidth - 100,
      });
    }
    let bottom = top + 40;
    for (const line of options.meta ?? []) {
      bottom += 12;
      this.text(line, this.contentRight, bottom, { size: 8.5, maxWidth: this.contentWidth });
    }
    this.y = bottom + 6;
    this.hline(this.contentLeft, this.contentRight, this.y, COLORS.brand, 1.2);
    this.y += 8;
  }

  /** A shaded section bar such as "א. פרטי המעסיק", on the page that its content starts on. */
  section(letter: string, title: string, note?: string): void {
    // the bar (20 points) with a table's header (17.5) and first two rows (33)
    this.ensure(70.5);
    const height = 17;
    this.rect(this.contentLeft, this.y, this.contentWidth, height, { fill: COLORS.sectionFill });
    this.rect(this.contentRight - 3, this.y, 3, height, { fill: COLORS.brand });
    const label = letter ? `${letter}. ${title}` : title;
    const width = this.text(label, this.contentRight - 8, this.y + 12, {
      size: 10,
      bold: true,
      color: COLORS.brand,
    });
    if (note) {
      this.text(note, this.contentRight - 16 - width, this.y + 12, {
        size: 7.5,
        color: COLORS.muted,
        maxWidth: this.contentWidth - width - 24,
      });
    }
    this.y += height + 3;
  }

  /** A row of bordered cells, right to left, each with a small label above its value. */
  fields(cells: FieldCell[], options: { height?: number } = {}): void {
    const height = options.height ?? 27;
    this.ensure(height + 2);
    const total = cells.reduce((sum, cell) => sum + (cell.width ?? 1), 0);
    let right = this.contentRight;
    for (const cell of cells) {
      const width = (this.contentWidth * (cell.width ?? 1)) / total;
      const left = right - width;
      this.rect(left, this.y, width, height, { stroke: COLORS.border });
      const labelRight = right - 4;
      if (cell.checked === undefined) {
        let codeWidth = 0;
        if (cell.code) {
          codeWidth = Math.max(18, this.measure(cell.code, 6.5) + 6);
          this.rect(left, this.y, codeWidth, 10, { fill: COLORS.headerFill });
          this.text(cell.code, left + codeWidth / 2, this.y + 7.5, {
            size: 6.5,
            align: 'center',
            color: COLORS.brand,
          });
        }
        this.text(cell.label, labelRight, this.y + 8.5, {
          size: 6.8,
          color: COLORS.muted,
          maxWidth: width - 8 - codeWidth,
        });
        if (cell.value) {
          const align = cell.valueAlign ?? 'right';
          const x = align === 'right' ? right - 5 : align === 'left' ? left + 5 : left + width / 2;
          this.text(cell.value, x, this.y + height - 6, {
            size: 9.5,
            bold: cell.bold,
            align,
            maxWidth: width - 10,
          });
        }
      } else {
        this.checkbox(right - 13, this.y + (height - 8) / 2, cell.checked);
        this.text(cell.label, right - 17, this.y + height / 2 + 3, {
          size: 8,
          maxWidth: width - 22 - (cell.code ? 20 : 0),
        });
      }
      right = left;
    }
    this.y += height;
  }

  /** Checkbox items in `columns` columns, right to left. */
  checkboxes(
    items: { label: string; checked: boolean }[],
    options: { columns?: number; rowHeight?: number } = {},
  ): void {
    const columns = options.columns ?? 2;
    const rowHeight = options.rowHeight ?? 15;
    const columnWidth = this.contentWidth / columns;
    for (let i = 0; i < items.length; i += columns) {
      this.ensure(rowHeight);
      for (const [column, item] of items.slice(i, i + columns).entries()) {
        const right = this.contentRight - column * columnWidth;
        this.checkbox(right - 12, this.y + (rowHeight - 8) / 2, item.checked);
        this.text(item.label, right - 17, this.y + rowHeight / 2 + 3, {
          size: 8.5,
          maxWidth: columnWidth - 22,
        });
      }
      this.y += rowHeight;
    }
  }

  /** Wrapped text, right-aligned (or left-aligned for LTR text). */
  paragraph(
    text: string,
    options: { size?: number; color?: Color; bold?: boolean; indent?: number } = {},
  ): void {
    const size = options.size ?? 8.5;
    const lineHeight = size * 1.45;
    const width = this.contentWidth - (options.indent ?? 0);
    const words = text.split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && this.measure(candidate, size, options.bold) > width) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
    for (const current of lines) {
      this.ensure(lineHeight);
      this.text(current, this.contentRight - (options.indent ?? 0), this.y + size, {
        size,
        color: options.color,
        bold: options.bold,
        direction: 'rtl',
      });
      this.y += lineHeight;
    }
  }

  /** A table with a header row, columns right to left; repeats the header after a page break. */
  table(columns: TableColumn[], rows: TableCell[][], options: TableOptions = {}): void {
    const fontSize = options.fontSize ?? 8.5;
    const rowHeight = options.rowHeight ?? fontSize + 8;
    const headerHeight = fontSize + 9;
    const total = columns.reduce((sum, column) => sum + column.width, 0);
    const widths = columns.map(column => (this.contentWidth * column.width) / total);

    const drawRow = (cells: TableCell[], kind: 'header' | 'body' | 'footer', index: number) => {
      const height = kind === 'header' ? headerHeight : rowHeight;
      if (kind === 'header')
        this.rect(this.contentLeft, this.y, this.contentWidth, height, { fill: COLORS.headerFill });
      if (kind === 'footer')
        this.rect(this.contentLeft, this.y, this.contentWidth, height, {
          fill: COLORS.sectionFill,
        });
      if (kind === 'body' && index % 2 === 1)
        this.rect(this.contentLeft, this.y, this.contentWidth, height, { fill: COLORS.zebra });
      let right = this.contentRight;
      for (const [i, column] of columns.entries()) {
        const width = widths[i];
        const left = right - width;
        this.rect(left, this.y, width, height, { stroke: COLORS.border, borderWidth: 0.4 });
        const cell = cells[i];
        const text = typeof cell === 'string' ? cell : (cell?.text ?? '');
        const bold = kind !== 'body' || (typeof cell === 'object' && !!cell?.bold);
        const align = kind === 'header' ? 'center' : (column.align ?? 'right');
        const x = align === 'right' ? right - 4 : align === 'left' ? left + 4 : left + width / 2;
        this.text(text, x, this.y + height / 2 + fontSize * 0.35, {
          size: kind === 'header' ? fontSize - 0.5 : fontSize,
          bold,
          align,
          maxWidth: width - 8,
        });
        right = left;
      }
      this.y += height;
    };

    this.ensure(headerHeight + rowHeight * Math.min(2, Math.max(rows.length, 1)));
    drawRow(
      columns.map(column => column.header),
      'header',
      0,
    );
    if (rows.length === 0 && options.emptyText) {
      this.rect(this.contentLeft, this.y, this.contentWidth, rowHeight, {
        stroke: COLORS.border,
        borderWidth: 0.4,
      });
      this.text(
        options.emptyText,
        this.contentLeft + this.contentWidth / 2,
        this.y + rowHeight / 2 + fontSize * 0.35,
        {
          size: fontSize,
          align: 'center',
          color: COLORS.muted,
        },
      );
      this.y += rowHeight;
    }
    for (const [index, row] of rows.entries()) {
      if (this.y + rowHeight > PAGE_HEIGHT - FOOTER_SPACE) {
        this.addPage();
        drawRow(
          columns.map(column => column.header),
          'header',
          0,
        );
      }
      drawRow(row, 'body', index);
    }
    for (const row of options.footerRows ?? []) {
      this.ensure(rowHeight);
      drawRow(row, 'footer', 0);
    }
  }

  /** Signature lines, right to left. */
  signatures(labels: string[], options: { values?: string[] } = {}): void {
    const height = 36;
    this.ensure(height + 4);
    const width = this.contentWidth / labels.length;
    for (const [i, label] of labels.entries()) {
      const right = this.contentRight - i * width;
      const lineTop = this.y + 22;
      this.hline(right - width + 14, right - 6, lineTop, COLORS.ink, 0.7);
      const value = options.values?.[i];
      if (value) this.text(value, right - 8, lineTop - 4, { size: 9.5, maxWidth: width - 22 });
      this.text(label, right - 6, lineTop + 10, {
        size: 7.5,
        color: COLORS.muted,
        maxWidth: width - 20,
      });
    }
    this.y += height;
  }

  /** Draws the footer on every page and returns the PDF bytes. */
  async finish(footerNote: string): Promise<Uint8Array> {
    const pages = this.pdf.getPages();
    for (const [index, page] of pages.entries()) {
      this.page = page;
      const top = PAGE_HEIGHT - 22;
      this.hline(this.contentLeft, this.contentRight, top - 9, COLORS.border, 0.5);
      this.text(footerNote, this.contentRight, top, {
        size: 6.5,
        color: COLORS.muted,
        maxWidth: this.contentWidth - 70,
      });
      this.text(`עמוד ${index + 1} מתוך ${pages.length}`, this.contentLeft, top, {
        size: 7,
        align: 'left',
        color: COLORS.muted,
      });
    }
    return this.pdf.save({ useObjectStreams: false });
  }
}

/** Standard footer: these PDFs are generated equivalents, not the official forms. */
export const GENERATED_NOTE =
  'מסמך זה הופק אוטומטית כמקבילה לטופס הרשמי; הטופס והוראות רשות המסים / המוסד לביטוח לאומי הם המקור המחייב.';
