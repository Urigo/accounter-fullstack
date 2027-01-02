import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getDocument, Util } from 'pdfjs-dist/legacy/build/pdf.mjs';
import sharp, { type Region } from 'sharp';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { annotated, pdf } from './files.js';
import { draw, startPagePictures } from './service.js';

const service = await startPagePictures({ port: 0 });
afterAll(service.close);

// A simple invoice names a font that everybody has, and does not bring it along. What the picture then
// shows is compared with the letters of the open fonts that stand in for it, drawn without pdf.js.

/** An empty picture of a page, to write on with one of these fonts. */
function sheet(font: string, size: number) {
  const [, family, face] = /^([^_]+)_(.+)$/.exec(font)!;
  const path = `@expo-google-fonts/${family!.toLowerCase()}/${face}/${font}.ttf`;
  expect(GlobalFonts.registerFromPath(fileURLToPath(import.meta.resolve(path)), font)).toBeTruthy();
  const canvas = createCanvas(1654, 2205);
  const context = canvas.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = 'black';
  context.font = `${size}px ${font}`;
  return { context, picture: () => canvas.toBuffer('image/jpeg') };
}

/** How far the brightness of two pictures of the same size is apart: 0 to 255. */
const difference = (one: Buffer, other: Buffer) =>
  one.reduce((sum, value, at) => sum + Math.abs(value - other[at]!), 0) / one.length;

const SCALE = 1654 / 600;

describe('Hebrew in a font that is not in the file', () => {
  const LETTERS = [...'אבגדהוזחטיךכלםמןנסעףפץצקרשת₪'];
  // The widths of Arial, as programs write them into the PDF.
  const WIDTHS = [
    563, 542, 399, 508, 602, 247, 382, 599, 590, 247, 509, 461, 463, 599, 601, 247, 353, 574, 529,
    566, 546, 461, 479, 550, 509, 694, 643, 815,
  ];
  const CODES = LETTERS.map((_, index) => (index < 27 ? 224 + index : 164));
  const NAMES = LETTERS.slice(0, -1).map((_, index) => `/afii${57664 + index}`);
  const SIZE = 60;
  const CELL = 80;
  /** Each letter has a cell of its own, seven in a row. `y` is the line it stands on, from the top. */
  const cells = LETTERS.map((letter, index) => ({
    letter,
    x: 20 + (index % 7) * CELL,
    y: 90 + Math.floor(index / 7) * 100,
    given: (WIDTHS[index]! * SIZE) / 1000,
    code: CODES[index]!.toString(16),
  }));

  function expected(font: string) {
    const { context, picture } = sheet(font, SIZE);
    for (const { letter, x, y, given } of cells) {
      // One that is wider than the file says is made narrower, any other stands in the middle.
      const own = context.measureText(letter).width;
      const start = x + Math.max(0, given - own) / 2;
      const narrower = Math.min(1, given / own);
      context.setTransform(SCALE * narrower, 0, 0, SCALE, SCALE * start, SCALE * y);
      context.fillText(letter, 0, 0);
    }
    return picture();
  }

  it.each([
    ['Arial', 32, 'Arimo_400Regular'],
    ['Arial,Bold', 32, 'Arimo_700Bold'],
    ['Arial,Italic', 96, 'Arimo_400Regular_Italic'],
    ['TimesNewRoman', 34, 'Tinos_400Regular'],
    ['CourierNew', 33, 'Cousine_400Regular'],
    ['SomeUnknownFont', 32, 'Arimo_400Regular'],
    ['SomeUnknownSerif', 34, 'Tinos_400Regular'],
  ])('draws each letter of %s', async (name, flags, font) => {
    const widths = Array.from({ length: 87 }, (_, at) => WIDTHS[CODES.indexOf(164 + at)] ?? 0);
    const file = pdf({
      resources: '/Font << /F 5 0 R >>',
      content: cells
        .map(({ x, y, code }) => `BT /F ${SIZE} Tf ${x} ${800 - y} Td <${code}> Tj ET`)
        .join('\n'),
      more: [
        `<< /Type /Font /Subtype /TrueType /BaseFont /${name} /FirstChar 164 /LastChar 250
           /Widths [${widths.join(' ')}] /FontDescriptor 6 0 R
           /Encoding << /BaseEncoding /WinAnsiEncoding
                        /Differences [164 /afii57636 224 ${NAMES.join(' ')}] >> >>`,
        `<< /Type /FontDescriptor /FontName /${name} /Flags ${flags} /ItalicAngle 0 /StemV 80
           /FontBBox [-665 -325 2000 1006] /Ascent 905 /Descent -212 /CapHeight 718 >>`,
      ],
    });
    const { picture } = await draw(service.port, file);
    const reference = expected(font);
    const wrong = [];
    for (const { letter, x, y } of cells) {
      const [left, top] = [Math.floor((x - 5) * SCALE), Math.floor((y - 65) * SCALE)];
      const cell = { left, top, width: Math.floor(CELL * SCALE), height: Math.floor(90 * SCALE) };
      const [drawn, wanted] = await Promise.all(
        [picture, reference].map(one => sharp(one).extract(cell).greyscale().raw().toBuffer()),
      );
      // The right letter in its right place differs by 0.2 at most, and any other by 1 or more.
      if (difference(drawn!, wanted!) > 0.5) wrong.push(letter);
    }
    expect(wrong).toEqual([]);
  });
});

describe('a word', () => {
  /** What is written in a picture, whatever its place and its size. */
  const shape = async (picture: Buffer) => {
    const word = await sharp(picture).trim({ threshold: 100 }).toBuffer();
    return sharp(word).resize(300, 100, { fit: 'fill' }).greyscale().raw().toBuffer();
  };
  const utf16 = (text: string) => Buffer.from(text, 'utf16le').swap16().toString('hex');

  const field = (value: string) =>
    annotated([
      `/Subtype /Widget /FT /Tx /T (t) /F 4 /Rect [0 700 300 750] /V <${utf16(`\ufeff${value}`)}>`,
    ]);
  const japanese = (text: string) =>
    pdf({
      content: `BT /F 99 Tf 50 500 Td <${utf16(text)}> Tj ET`,
      resources: '/Font << /F 5 0 R >>',
      more: [
        `<< /Type /Font /Subtype /Type0 /BaseFont /SomeFont /Encoding /UniJIS-UCS2-H
            /DescendantFonts [<< /Type /Font /Subtype /CIDFontType0 /BaseFont /SomeFont /DW 1000
              /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >>
              /FontDescriptor << /Type /FontDescriptor /FontName /SomeFont /Flags 4
                /FontBBox [0 -120 1000 880] /Ascent 880 /Descent -120 >> >>] >>`,
      ],
    });

  it.each([
    ['in a field that has no picture of it', field('Name'), 'Name', 'Arimo_400Regular'],
    ['in such a field, in Hebrew', field('שלום'), 'שלום', 'Arimo_400Regular'],
    ['in an encoding for Japanese', japanese('R'), 'R', 'Cousine_400Regular'],
  ])('is drawn %s', async (_, file, word, font) => {
    const { picture } = await draw(service.port, file);
    const { context, picture: reference } = sheet(font, 300);
    context.fillText(word, 100, 500);
    // The right word differs by 12 at most, and another word, order of letters or font by 25 or more.
    expect(difference(await shape(picture), await shape(reference()))).toBeLessThan(20);
  });
});

it.each([
  ['opcn1214-generator/documentation/specifications/1214-2025.pdf', 2, 71],
  ['shaam6111-generator/specifications/IncomeTax_software-houses-6111-2023.pdf', 3, 10],
])('shows every text of the official form %s', async (path, pageNumber, count) => {
  const file = readFileSync(new URL(`../../${path}`, import.meta.url));
  const { pages, picture } = await draw(service.port, file, pageNumber);
  expect(pages).toBe(count);
  const document = await getDocument({ data: new Uint8Array(file), verbosity: 0 }).promise;
  const page = await document.getPage(pageNumber);
  const { width: pictureWidth } = await sharp(picture).metadata();
  const viewport = page.getViewport({ scale: pictureWidth / page.getViewport({ scale: 1 }).width });
  const { items } = await page.getTextContent();
  let texts = 0;
  const invisible = [];
  for (const item of items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const [, , , , x, y] = Util.transform(viewport.transform, item.transform) as number[];
    const [width, height] = [item.width, item.height].map(size => Math.ceil(size * viewport.scale));
    const box = { left: Math.floor(x!), top: Math.floor(y! - height! * 0.8), width, height };
    const text = await sharp(picture)
      .extract(box as Region)
      .greyscale()
      .raw()
      .toBuffer();
    texts++;
    if (Math.max(...text) - Math.min(...text) < 60) invisible.push(item.str);
  }
  expect(texts).toBeGreaterThan(50);
  expect(invisible).toEqual([]);
});
