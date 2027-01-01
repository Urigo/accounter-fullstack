import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import libheif from 'libheif-js/libheif-wasm/libheif.js';
import sharp from 'sharp';
import type { Kind } from '../kind.js';
import { boxOf, QUALITY, type Drawn } from './picture.js';

// sharp opens many more formats than these, also by a path, and writes files past the limits of Node.
sharp.block({ operation: ['VipsForeignLoad', 'VipsForeignSave'] });
sharp.unblock({
  operation: [
    'VipsForeignLoadJpegBuffer',
    'VipsForeignLoadPngBuffer',
    'VipsForeignLoadNsgifBuffer',
    'VipsForeignLoadWebpBuffer',
    'VipsForeignLoadTiffBuffer',
    'VipsForeignLoadHeifBuffer', // AVIF: this library has no decoder for HEIC
    'VipsForeignSaveJpegBuffer',
  ],
});

const heif = libheif({
  wasmBinary: readFileSync(
    fileURLToPath(import.meta.resolve('libheif-js/libheif-wasm/libheif.wasm')),
  ),
});

function openHeic(file: Buffer) {
  const context = heif.heif_context_alloc();
  heif.heif_context_read_from_memory(context, file);
  // Turned and mirrored already, as the file says.
  const { image, channels } = heif.heif_js_decode_image2(
    heif.heif_js_context_get_primary_image_handle(context),
    heif.heif_colorspace.heif_colorspace_RGB,
    heif.heif_chroma.heif_chroma_interleaved_RGBA,
  );
  // One for each part of the photo that cannot be read, and is green now.
  if (heif._heif_image_get_decoding_warnings(image.$$.ptr, 0, 0, 0)) throw new Error('Damaged');
  const { data, stride, width, height } = channels[0];
  return sharp(data, { raw: { width: stride / 4, height, channels: 4 } }).extract({
    left: 0,
    top: 0,
    width,
    height,
  });
}

export async function drawPhoto(
  file: Buffer,
  kind: Kind,
  page: number,
  dpi: number,
): Promise<Drawn> {
  try {
    // The images in a TIFF are pages. The frames of a GIF or a WebP are not.
    const pages = (kind === 'tiff' && (await sharp(file).metadata()).pages) || 1;
    if (page > pages) return { error: 'NO_SUCH_PAGE', pages };
    const photo =
      kind === 'heic'
        ? openHeic(file)
        : sharp(file, { page: page - 1, autoOrient: true, failOn: 'error' });
    const picture = await photo
      .resize({ ...boxOf(dpi), fit: 'inside', withoutEnlargement: true })
      .flatten({ background: 'white' })
      .jpeg({ quality: QUALITY })
      .toBuffer();
    return { pages, picture };
  } catch (error) {
    return { error: /pixel limit/.test(String(error)) ? 'TOO_LARGE' : 'DAMAGED' };
  }
}
