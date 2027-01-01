import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AnnotationMode,
  getDocument,
  PasswordException,
  VerbosityLevel,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import 'pdfjs-dist/legacy/build/pdf.worker.mjs'; // else it would be loaded with the first file
import './browser.js';
import { boxOf, QUALITY, type Drawn } from './picture.js';

const pathOf = (file: string) => fileURLToPath(import.meta.resolve(file));
const pdfjs = join(dirname(pathOf('pdfjs-dist/legacy/build/pdf.mjs')), '../..');

const options = {
  cMapUrl: join(pdfjs, 'cmaps/'),
  cMapPacked: true,
  iccUrl: join(pdfjs, 'iccs/'),
  standardFontDataUrl: join(pdfjs, 'standard_fonts/'),
  wasmUrl: join(pdfjs, 'wasm/'),
  useWorkerFetch: true,
  isOffscreenCanvasSupported: true,
  disableWorkerRendering: true,
  verbosity: VerbosityLevel.WARNINGS,
};

// pdf.js leaves out what it cannot read, and says so only here.
let hasLeftOut = false;
console.warn = (message: string) => {
  hasLeftOut ||= /ignoring|Unable to decode/.test(message);
};

// Simple invoices name Arial, Times or Courier and bring no font along. These open fonts were made to
// take their place, and have Hebrew. Their names are the ones that pdf.js asks for.
for (const [font, name, kind] of [
  ['Arimo', 'Helvetica', 'sans-serif'],
  ['Tinos', 'Times', 'serif'],
  ['Cousine', 'Courier', 'monospace'],
] as const) {
  for (const [face, weight, style] of [
    ['400Regular', 400, 'normal'],
    ['700Bold', 700, 'normal'],
    ['400Regular_Italic', 400, 'italic'],
    ['700Bold_Italic', 700, 'italic'],
  ] as const) {
    const path = pathOf(`@expo-google-fonts/${font.toLowerCase()}/${face}/${font}_${face}.ttf`);
    GlobalFonts.registerFromPath(path, name, { weight, style });
    GlobalFonts.registerFromPath(path, kind);
  }
}

export async function drawPdf(file: Buffer, pageNumber: number, dpi: number): Promise<Drawn> {
  let document;
  try {
    document = await getDocument({ ...options, data: new Uint8Array(file) }).promise;
  } catch (error) {
    return { error: error instanceof PasswordException ? 'LOCKED' : 'DAMAGED' };
  }
  const pages = document.numPages;
  if (pageNumber > pages) return { error: 'NO_SUCH_PAGE', pages };
  const page = await document.getPage(pageNumber);

  // The Hebrew letters of our fonts are wider than those of Arial and Times. pdf.js fits letters into
  // the widths that the file gives, but not where a name promises that they are right already.
  const resolve = page.commonObjs.resolve.bind(page.commonObjs);
  page.commonObjs.resolve = (id: string, font: { missingFile?: boolean } | null) => {
    if (font?.missingFile) Object.defineProperty(font, 'remeasure', { value: true });
    resolve(id, font);
  };

  // The text of a field without a picture of its own is drawn only when it seems to be typed in. Not
  // for a checkbox: any value checks it, and one that is off often has no picture.
  for (const { id, fieldType, hasAppearance, fieldValue } of await page.getAnnotations()) {
    if (/^(Tx|Ch)$/.test(fieldType) && !hasAppearance && fieldValue) {
      document.annotationStorage.setValue(id, { value: fieldValue });
    }
  }

  const box = boxOf(dpi);
  const size = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({
    scale: Math.min(box.width / size.width, box.height / size.height),
  });
  const canvas = createCanvas(
    Math.max(1, Math.round(viewport.width)),
    Math.max(1, Math.round(viewport.height)),
  );
  await page.render({
    canvas,
    canvasContext: canvas.getContext('2d'),
    viewport,
    background: 'white',
    annotationMode: AnnotationMode.ENABLE_STORAGE,
  }).promise;
  // Better no picture of a scan than an empty one. A page that is meant to be empty is drawn.
  if (hasLeftOut && canvas.data().every(byte => byte === 255)) return { error: 'DAMAGED' };
  return { pages, picture: await canvas.encode('jpeg', QUALITY) };
}
