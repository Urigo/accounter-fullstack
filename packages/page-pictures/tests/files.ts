import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import sharp from 'sharp';

// Everything in these files is made up.

/**
 * Made with programs that the tests do not have. `sides.*`, `turned.heic` and `tiles.heic` are the
 * picture below. The PDFs are one red bar: `restricted.pdf` opens without a password, `locked.pdf` asks
 * for one.
 */
export const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

/** 120×80 pixels that look different on every side. In squares of 20 pixels: */
export const SIDES = `
  red blue  blue  white white green
  red white white white white green
  red white white white white green
  red white white white white green`;

const WIDTH = 120;
const HEIGHT = 80;
const pixels = Buffer.alloc(WIDTH * HEIGHT * 3, 255);
for (let y = 0; y < HEIGHT; y++) {
  for (let x = 0; x < WIDTH; x++) {
    const at = 3 * (y * WIDTH + x);
    if (x < 20) pixels.set([220, 20, 20], at);
    else if (x >= 100) pixels.set([20, 160, 20], at);
    else if (x < 60 && y < 20) pixels.set([20, 20, 220], at);
  }
}
export const sides = () => sharp(pixels, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } });

export const plain = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 3, background } });

type PdfObject = string | { dict: string; data: Buffer | string };

/** A PDF with one page. `more` are its objects from number 5 on. */
export function pdf({
  content = '',
  resources = '',
  more = [] as PdfObject[],
  mediaBox = '0 0 600 800',
  page = '',
  catalog = '',
}) {
  const objects: PdfObject[] = [
    `<< /Type /Catalog /Pages 2 0 R ${catalog} >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [${mediaBox}] /Contents 4 0 R
      /Resources << ${resources} >> ${page} >>`,
    { dict: '/Filter /FlateDecode', data: deflateSync(content) },
    ...more,
  ];
  const parts: (Buffer | string)[] = ['%PDF-1.7\n'];
  objects.forEach((object, index) => {
    parts.push(`${index + 1} 0 obj\n`);
    if (typeof object === 'string') parts.push(object);
    else {
      parts.push(`<< ${object.dict} /Length ${object.data.length} >>\nstream\n`);
      parts.push(object.data, '\nendstream');
    }
    parts.push('\nendobj\n');
  });
  parts.push('trailer << /Root 1 0 R >>');
  return Buffer.concat(parts.map(part => Buffer.from(part as string, 'latin1')));
}

/** A PDF whose page is an image, as scanners write it. It fills the lower 600×400 points. */
export const scan = (dict: string, data: Buffer, more: PdfObject[] = [], width = WIDTH) =>
  pdf({
    content: 'q 600 0 0 400 0 0 cm /I Do Q',
    resources: '/XObject << /I 5 0 R >>',
    more: [
      {
        dict: `/Type /XObject /Subtype /Image /Width ${width} /Height ${HEIGHT} ${dict}`,
        data,
      },
      ...more,
    ],
  });

/** Small in every way, but it takes many seconds: layer upon layer of a hardly visible colour. */
export const slow = (layers = 20_000) =>
  pdf({
    content: '/G gs 1 0 0 rg ' + '0 0 600 800 re f '.repeat(layers),
    resources: '/ExtGState << /G << /ca 0.01 >> >>',
  });

/** A PDF with these annotations. `more` are its objects from number 5 on. */
export const annotated = (annotations: string[], more: PdfObject[] = []) => {
  const list = annotations.map((_, index) => `${5 + more.length + index} 0 R`).join(' ');
  return pdf({
    page: `/Annots [${list}]`,
    catalog: `/AcroForm << /Fields [${list}] /DA (/Helv 0 Tf 0 g) /DR << /Font << /Helv
      << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>`,
    more: [...more, ...annotations.map(annotation => `<< /Type /Annot ${annotation} >>`)],
  });
};
