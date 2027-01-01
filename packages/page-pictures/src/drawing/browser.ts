import { readFileSync } from 'node:fs';
import { createCanvas, ImageData, loadImage } from '@napi-rs/canvas';

// Parts of a browser that Node does not have. Where pdf.js misses one, it leaves something out and says
// nothing: grey scans, colour profiles, the text of form fields that carry no picture of their own.

const bitmaps = new WeakSet<object>();
const copy = globalThis.structuredClone;

Object.assign(globalThis, {
  ImageData,

  // For an image with a side of more than 32768 pixels.
  async createImageBitmap(bmp: Blob) {
    return Object.assign(await loadImage(await bmp.arrayBuffer()), { close() {} });
  },

  async fetch(path: string) {
    // These fonts of pdf.js have no Hebrew letters and no shekel sign, and it leaves out what a font
    // lacks without a word. Refused here, they are replaced by the fonts that ./pdf.ts registers.
    const lacksHebrew = /LiberationSans|FoxitFixed|FoxitSerif/.test(path);
    return lacksHebrew ? new Response(null, { status: 404 }) : new Response(readFileSync(path));
  },

  XMLHttpRequest: class {
    response?: ArrayBuffer;
    #path = '';
    open(_method: string, path: string) {
      this.#path = path;
    }
    send() {
      this.response = new Uint8Array(readFileSync(this.#path)).buffer;
    }
  },

  OffscreenCanvas: class {
    constructor(width: number, height: number) {
      const canvas = createCanvas(width, height);
      return Object.assign(canvas, {
        transferToImageBitmap() {
          bitmaps.add(canvas);
          return canvas;
        },
        close() {},
      });
    }
  },

  // The two halves of pdf.js send each other copies. A canvas cannot be copied, and need not be.
  structuredClone(value: unknown, options?: { transfer?: object[] }) {
    return options?.transfer?.some(part => bitmaps.has(part))
      ? value
      : copy(value, options as Parameters<typeof copy>[1]);
  },
});
