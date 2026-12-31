import { StandardFonts, type PDFDocument, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { hasRtl, toVisual } from './bidi.js';
import { NOTO_SANS_HEBREW_BOLD, NOTO_SANS_HEBREW_REGULAR } from './fonts/embedded.js';

/**
 * A character no embedded font can draw. It would vanish from the form, so the form is refused. The
 * error names the value and not its text, which may be a person's name or address: errors are logged.
 */
export class UnprintableCharacterError extends Error {
  readonly character: string;
  /** `ref` and `label` of the value the character is in */
  readonly ref: string | undefined;
  readonly label: string | undefined;

  constructor(character: string, value?: { ref: string; label: string }) {
    const code = character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0');
    super(`The form cannot show the character U+${code}`);
    this.name = 'UnprintableCharacterError';
    this.character = character;
    this.ref = value?.ref;
    this.label = value?.label;
  }
}

interface Face {
  hasGlyphForCodePoint(cp: number): boolean;
  glyphForCodePoint(cp: number): { id: number };
  layout(text: string): { glyphs: { id: number }[] };
}

interface FontPair {
  hebrew: PDFFont;
  latin: PDFFont;
}

interface Run {
  font: PDFFont;
  text: string;
}

/**
 * How wide a run is drawn. Character by character: pdf-lib measures a run of a standard font with
 * its kerning, but draws it without, so a name such as AVATAR would come out wider than its box.
 */
function runWidth({ font, text }: Run, size: number): number {
  return [...text].reduce((sum, char) => sum + font.widthOfTextAtSize(char, size), 0);
}

export interface LineStyle {
  size: number;
  bold?: boolean;
  color: RGB;
}

/**
 * Text with its spacing made plain: a file pads with spaces, and a form shows one line. Characters
 * that nobody sees, such as a zero-width space or a direction mark that came along with a pasted
 * name, are left out.
 */
export function plainText(text: string): string {
  return text
    .replaceAll(/\s+/g, ' ')
    .replaceAll(/[\p{Cc}\p{Cf}]/gu, '')
    .trim();
}

/**
 * Draws one line of Hebrew, Latin or mixed text. The Hebrew font has no digits and few signs, so
 * each line is drawn in runs: Hebrew letters in it, everything else in Helvetica.
 */
export class TextWriter {
  private readonly regular: FontPair;
  private readonly bold: FontPair;
  private readonly hebrewFace: Face;
  private readonly latinCharacters: ReadonlySet<number>;
  /** fontkit shapes a Hebrew run right to left by itself, so it takes the run in logical order */
  private readonly reversesRtl: boolean;

  private constructor(regular: FontPair, bold: FontPair, hebrewFace: Face) {
    this.regular = regular;
    this.bold = bold;
    this.hebrewFace = hebrewFace;
    this.latinCharacters = new Set(regular.latin.getCharacterSet());
    this.reversesRtl =
      hebrewFace.layout('אב').glyphs[0]!.id === hebrewFace.glyphForCodePoint(0x05_d1).id;
  }

  static async create(pdf: PDFDocument): Promise<TextWriter> {
    pdf.registerFontkit(fontkit);
    const hebrewBytes = Uint8Array.from(atob(NOTO_SANS_HEBREW_REGULAR), char => char.charCodeAt(0));
    const [hebrew, hebrewBold, latin, latinBold] = await Promise.all([
      pdf.embedFont(hebrewBytes, { subset: true }),
      pdf.embedFont(NOTO_SANS_HEBREW_BOLD, { subset: true }),
      pdf.embedFont(StandardFonts.Helvetica),
      pdf.embedFont(StandardFonts.HelveticaBold),
    ]);
    const face = fontkit.create(hebrewBytes as Buffer) as unknown as Face;
    return new TextWriter({ hebrew, latin }, { hebrew: hebrewBold, latin: latinBold }, face);
  }

  private runs(text: string, bold: boolean): Run[] {
    const fonts = bold ? this.bold : this.regular;
    const runs: Run[] = [];
    for (const char of toVisual(text, hasRtl(text) ? 'rtl' : 'ltr')) {
      const cp = char.codePointAt(0)!;
      let font: PDFFont;
      if (hasRtl(char)) {
        if (!this.hebrewFace.hasGlyphForCodePoint(cp)) {
          throw new UnprintableCharacterError(char);
        }
        font = fonts.hebrew;
      } else if (this.latinCharacters.has(cp)) {
        font = fonts.latin;
      } else if (this.hebrewFace.hasGlyphForCodePoint(cp)) {
        font = fonts.hebrew;
      } else {
        throw new UnprintableCharacterError(char);
      }
      const last = runs.at(-1);
      if (last?.font === font) {
        last.text += char;
      } else {
        runs.push({ font, text: char });
      }
    }
    return runs;
  }

  /** Throws, naming the value, when its text has a character that cannot be drawn */
  assertPrintable(value: { ref: string; label: string; text: string }): void {
    try {
      this.runs(value.text, false);
    } catch (error) {
      throw error instanceof UnprintableCharacterError
        ? new UnprintableCharacterError(error.character, value)
        : error;
    }
  }

  width(text: string, size: number, bold = false): number {
    return this.runs(text, bold).reduce((sum, run) => sum + runWidth(run, size), 0);
  }

  /** The largest size up to `size` at which the text is no wider than `width`; none from `min` up */
  fittingSize(text: string, width: number, size: number, min: number, bold = false): number | null {
    const natural = this.width(text, size, bold);
    const fitting = natural > width ? (size * width) / natural : size;
    return fitting >= min ? fitting : null;
  }

  /** Splits text into lines no wider than `width`, between words where it can */
  wrap(text: string, width: number, size: number, bold = false): string[] {
    const fits = (line: string) => this.width(line, size, bold) <= width;
    const lines: string[] = [];
    let line = '';
    for (const word of text.split(' ')) {
      const longer = line ? `${line} ${word}` : word;
      if (fits(longer)) {
        line = longer;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const char of word) {
        if (line && !fits(line + char)) {
          lines.push(line);
          line = '';
        }
        line += char;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  /** Draws a line with its left end at `x`; `y` is the baseline, from the bottom of the page */
  draw(page: PDFPage, text: string, x: number, y: number, style: LineStyle): void {
    let cursor = x;
    for (const { font, text: run } of this.runs(text, style.bold ?? false)) {
      const drawn = this.reversesRtl && hasRtl(run) ? [...run].reverse().join('') : run;
      page.drawText(drawn, { x: cursor, y, size: style.size, font, color: style.color });
      cursor += runWidth({ font, text: run }, style.size);
    }
  }
}
