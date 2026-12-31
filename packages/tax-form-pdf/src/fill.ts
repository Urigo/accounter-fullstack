import { PDFDocument, rgb, type PDFPage } from 'pdf-lib';
import { plainText, TextWriter } from './text.js';

/** A place on a page: its number from 1, and points from the page's top left corner */
export interface FormBox {
  page: number;
  x0: number;
  top: number;
  x1: number;
  bottom: number;
}

/** A value that has a place on the official form */
export interface FormValue {
  /** Names the value for whoever checks the form, e.g. its field in the transmission file */
  ref: string;
  /** What the continuation sheet calls the value, when its box is too small for it */
  label: string;
  text: string;
  box: FormBox;
  /** The box is divided into this many cells, one character in each, filled from the right */
  cells?: number;
  align?: 'right' | 'left' | 'center';
  /** The largest font size; a longer text gets a smaller one */
  size?: number;
}

/** A value with no place on the official form */
export interface ListedValue {
  ref: string;
  label: string;
  text: string;
}

export interface SheetSection {
  title: string;
  values: readonly ListedValue[];
}

/** A place to sign that the official form has no room for */
export interface SignatureBlock {
  ref: string;
  name: string;
}

export interface ContinuationSheet {
  title: string;
  sections: readonly SheetSection[];
  signatures?: { title: string; declaration: string; blocks: readonly SignatureBlock[] };
  /** The section for the values whose box on the form is too small */
  tooLongTitle: string;
}

export interface FillFormInput {
  /** The blank official form */
  template: Uint8Array;
  values: readonly FormValue[];
  continuation: ContinuationSheet;
  /**
   * A line in the bottom margin of every page, that ties the page to the file it shows. Its parts
   * are drawn from right to left, each in its own direction: a file name stays readable that way
   */
  footer: readonly string[];
  /** The PDF's own title */
  title: string;
  creationDate: Date;
}

/** A value as drawn: what, broken into which lines, and where */
export interface PlacedValue {
  ref: string;
  text: string;
  lines: readonly string[];
  box: FormBox;
}

export interface FilledForm {
  pdf: Uint8Array;
  /** The pages of the official form; the continuation sheets follow them */
  formPages: number;
  pages: number;
  /** The values the continuation sheets hold: for whoever offers the form to say so before it is signed */
  continued: ListedValue[];
  /** Every text added to the blank form, labels and footers of the added sheets included */
  placed: PlacedValue[];
}

/**
 * Printed in a box that is too small for its value, which is then on the continuation sheet: the
 * first of these that fits
 */
export const SEE_CONTINUATION = ['ראו דף המשך', 'המשך', '*'] as const;

const INK = rgb(0, 0, 0.55);
const BLACK = rgb(0, 0, 0);
const GRAY = rgb(0.35, 0.35, 0.35);
const DEFAULT_SIZE = 9;
const MIN_SIZE = 5;
const PADDING = 1.5;
/** The part of a font's size that capital letters and digits rise over the baseline */
const CAP_HEIGHT = 0.72;

const SHEET = { width: 595.28, height: 841.89, margin: 36, bottom: 806, gutter: 18 };
const FOOTER = { size: 6, baseline: 831, gap: 4 };

class Pages {
  readonly placed: PlacedValue[] = [];
  private readonly pdf: PDFDocument;
  private readonly writer: TextWriter;

  constructor(pdf: PDFDocument, writer: TextWriter) {
    this.pdf = pdf;
    this.writer = writer;
  }

  private page(number: number): PDFPage {
    const page = this.pdf.getPages()[number - 1];
    if (!page) {
      throw new Error(`The form has no page ${number}`);
    }
    return page;
  }

  /** Draws the value in its box; false when it does not fit there at a readable size */
  value({ ref, text, box, cells, align = 'center', size = DEFAULT_SIZE }: FormValue): boolean {
    const page = this.page(box.page);
    const baseline = (used: number) =>
      page.getHeight() - (box.top + box.bottom + used * CAP_HEIGHT) / 2;
    if (cells === undefined) {
      const room = box.x1 - box.x0 - 2 * PADDING;
      const fitting = this.writer.fittingSize(text, room, size, MIN_SIZE);
      if (fitting === null) {
        return false;
      }
      const slack = room - this.writer.width(text, fitting);
      const offset = { left: 0, center: slack / 2, right: slack }[align];
      this.writer.draw(page, text, box.x0 + PADDING + offset, baseline(fitting), {
        size: fitting,
        color: INK,
      });
    } else {
      const characters = [...text];
      if (characters.length > cells) {
        return false;
      }
      const pitch = (box.x1 - box.x0) / cells;
      const first = cells - characters.length;
      for (const [index, character] of characters.entries()) {
        const width = this.writer.width(character, size);
        const x = box.x0 + (first + index + 0.5) * pitch - width / 2;
        this.writer.draw(page, character, x, baseline(size), { size, color: INK });
      }
    }
    this.placed.push({ ref, text, lines: [text], box });
    return true;
  }

  /** Draws lines one under the other from `top`, right-aligned at `x1`; returns where they end */
  lines(
    ref: string,
    lines: readonly string[],
    place: { page: number; x0: number; x1: number; top: number },
    style: { size: number; bold?: boolean; color?: typeof BLACK; align?: 'right' | 'left' },
  ): number {
    const { size, bold = false, color = BLACK, align = 'right' } = style;
    const page = this.page(place.page);
    const leading = size * 1.3;
    for (const [index, line] of lines.entries()) {
      const x = align === 'left' ? place.x0 : place.x1 - this.writer.width(line, size, bold);
      this.writer.draw(page, line, x, page.getHeight() - place.top - index * leading - size, {
        size,
        bold,
        color,
      });
    }
    const bottom = place.top + lines.length * leading;
    this.placed.push({ ref, text: lines.join(' '), lines, box: { ...place, bottom } });
    return bottom;
  }

  rule(number: number, x0: number, x1: number, top: number): void {
    const page = this.page(number);
    const y = page.getHeight() - top;
    page.drawLine({
      start: { x: x0, y },
      end: { x: x1, y },
      thickness: 0.5,
      color: GRAY,
    });
  }
}

/** Lays out the sheets that follow the official form: titles, then values in two columns */
class Sheets {
  private column = 0;
  private y = 0;
  private top = 0;
  private readonly pdf: PDFDocument;
  private readonly writer: TextWriter;
  private readonly pages: Pages;
  private readonly title: string;
  private labels = 0;

  constructor(pdf: PDFDocument, writer: TextWriter, pages: Pages, title: string) {
    this.pdf = pdf;
    this.writer = writer;
    this.pages = pages;
    this.title = title;
    this.addPage();
  }

  private get number(): number {
    return this.pdf.getPageCount();
  }

  private label(): string {
    this.labels += 1;
    return `label:${this.labels}`;
  }

  private addPage(): void {
    this.pdf.addPage([SHEET.width, SHEET.height]);
    const bottom = this.pages.lines(
      this.label(),
      [this.title],
      {
        page: this.number,
        x0: SHEET.margin,
        x1: SHEET.width - SHEET.margin,
        top: SHEET.margin,
      },
      { size: 12, bold: true },
    );
    this.top = bottom + 6;
    this.y = this.top;
    this.column = 0;
  }

  private span(): { x0: number; x1: number } {
    const width = (SHEET.width - 2 * SHEET.margin - SHEET.gutter) / 2;
    const x1 = SHEET.width - SHEET.margin - this.column * (width + SHEET.gutter);
    return { x0: x1 - width, x1 };
  }

  /** Moves to the next column, or to a new page, unless `height` points are left in this one */
  private ensure(height: number): void {
    if (this.y + height <= SHEET.bottom) {
      return;
    }
    if (this.column === 0) {
      this.column = 1;
      this.y = this.top;
    } else {
      this.addPage();
    }
  }

  section({ title, values }: SheetSection): void {
    const lines = this.writer.wrap(title, this.span().x1 - this.span().x0, 9, true);
    this.ensure(lines.length * 11.7 + 24);
    const { x0, x1 } = this.span();
    this.y += 4;
    this.y = this.pages.lines(
      this.label(),
      lines,
      { page: this.number, x0, x1, top: this.y },
      { size: 9, bold: true },
    );
    this.pages.rule(this.number, x0, x1, this.y + 1);
    this.y += 4;
    for (const value of values) {
      this.value(value);
    }
  }

  private value({ ref, label, text }: ListedValue): void {
    const size = 7.5;
    const gap = 6;
    const width = this.span().x1 - this.span().x0;
    const beside = this.writer.width(text, size) <= width * 0.45;
    const valueLines = beside ? [text] : this.writer.wrap(text, width, size);
    const valueWidth = beside ? this.writer.width(text, size) : 0;
    const labelLines = this.writer.wrap(label, width - valueWidth - gap, size);
    const rows = beside
      ? Math.max(labelLines.length, 1)
      : labelLines.length + Math.max(valueLines.length, 1);
    this.ensure(rows * size * 1.3 + 2);
    const { x0, x1 } = this.span();
    const place = { page: this.number, top: this.y };
    const labelBottom = this.pages.lines(
      this.label(),
      labelLines,
      { ...place, x0: x0 + valueWidth + gap, x1 },
      { size, color: GRAY },
    );
    const valueBottom = this.pages.lines(
      ref,
      valueLines,
      beside ? { ...place, x0, x1: x0 + valueWidth } : { ...place, top: labelBottom, x0, x1 },
      { size, color: INK },
    );
    this.y = Math.max(labelBottom, valueBottom) + 2;
  }

  signatures({ title, declaration, blocks }: NonNullable<ContinuationSheet['signatures']>): void {
    const size = 8;
    const inner = this.span().x1 - this.span().x0;
    const text = this.writer.wrap(declaration, inner, size);
    const blockHeight = 58;
    this.ensure(20 + text.length * size * 1.3 + blockHeight);
    const at = () => ({ page: this.number, ...this.span(), top: this.y });
    this.y += 4;
    this.y = this.pages.lines(this.label(), [title], at(), { size: 9, bold: true });
    this.y = this.pages.lines(this.label(), text, at(), { size });
    for (const { ref, name } of blocks) {
      this.ensure(blockHeight);
      this.y += 8;
      const lines = this.writer.wrap(name, inner, size);
      this.y = this.pages.lines(ref, lines, at(), { size, color: INK });
      this.y += 22;
      const { x0, x1 } = this.span();
      const middle = (x0 + x1) / 2;
      this.pages.rule(this.number, middle + 6, x1, this.y);
      this.pages.rule(this.number, x0, middle - 6, this.y);
      const under = { page: this.number, top: this.y + 1 };
      this.pages.lines(this.label(), ['תאריך'], { ...under, x0: middle + 6, x1 }, { size: 7 });
      this.y = this.pages.lines(
        this.label(),
        ['חתימה'],
        { ...under, x0, x1: middle - 6 },
        { size: 7 },
      );
    }
  }
}

/**
 * Fills a blank official form. Nothing is cut and nothing is dropped: a value too long for its box
 * goes to the continuation sheet, with a pointer in the box, and a character no font has is an
 * error.
 */
export async function fillForm(input: FillFormInput): Promise<FilledForm> {
  const { template, continuation, footer, title, creationDate } = input;
  const pdf = await PDFDocument.load(template, { updateMetadata: false });
  const writer = await TextWriter.create(pdf);
  const pages = new Pages(pdf, writer);
  const formPages = pdf.getPageCount();

  const tooLong: ListedValue[] = [];
  for (const value of input.values) {
    const text = plainText(value.text);
    writer.assertPrintable({ ...value, text });
    if (text === '' || pages.value({ ...value, text })) {
      continue;
    }
    tooLong.push({ ref: value.ref, label: value.label, text });
    const pointer = { ...value, ref: `see:${value.ref}`, cells: undefined, size: 7 };
    if (!SEE_CONTINUATION.some(see => pages.value({ ...pointer, text: see, align: 'center' }))) {
      throw new Error(`The box of ${value.ref} has no room for anything`);
    }
  }

  const sections = [
    { title: continuation.tooLongTitle, values: tooLong },
    ...continuation.sections.map(section => ({
      title: section.title,
      values: section.values
        .map(value => ({ ...value, text: plainText(value.text) }))
        .filter(value => value.text !== ''),
    })),
  ].filter(section => section.values.length > 0);
  const signatures = continuation.signatures && {
    ...continuation.signatures,
    blocks: continuation.signatures.blocks
      .map(block => ({ ...block, name: plainText(block.name) }))
      .filter(block => block.name !== ''),
  };
  for (const { values } of sections) {
    values.forEach(value => writer.assertPrintable(value));
  }
  for (const { ref, name } of signatures?.blocks ?? []) {
    writer.assertPrintable({ ref, label: signatures!.title, text: name });
  }
  if (sections.length > 0 || signatures?.blocks.length) {
    const sheets = new Sheets(pdf, writer, pages, continuation.title);
    for (const section of sections) {
      sheets.section(section);
    }
    if (signatures?.blocks.length) {
      sheets.signatures(signatures);
    }
  }

  const total = pdf.getPageCount();
  for (let page = 1; page <= total; page += 1) {
    let x1 = SHEET.width - SHEET.margin;
    for (const [index, part] of [...footer, `עמוד ${page} מתוך ${total}`].entries()) {
      const x0 = x1 - writer.width(part, FOOTER.size);
      pages.lines(
        `footer:${page}:${index}`,
        [part],
        { page, x0, x1, top: FOOTER.baseline - FOOTER.size },
        { size: FOOTER.size, color: GRAY },
      );
      x1 = x0 - FOOTER.gap;
    }
  }

  pdf.setTitle(title);
  pdf.setProducer('@accounter/tax-form-pdf (pdf-lib)');
  pdf.setModificationDate(creationDate);
  return {
    pdf: await pdf.save(),
    formPages,
    pages: pdf.getPageCount(),
    continued: sections.flatMap(({ values }) => values),
    placed: pages.placed,
  };
}
