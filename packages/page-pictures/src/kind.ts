export type Kind = 'pdf' | 'tiff' | 'heic' | 'jpeg' | 'png' | 'gif' | 'webp' | 'avif';

/** Tells the kind of a file by its first bytes only: what a sender calls it proves nothing. */
export function kindOf(file: Buffer): Kind | undefined {
  const start = file.toString('latin1', 0, 1024);
  if (start.startsWith('\xff\xd8\xff')) return 'jpeg';
  if (start.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
  if (/^GIF8[79]a/.test(start)) return 'gif';
  if (/^RIFF[^]{4}WEBP/.test(start)) return 'webp';
  if (/^(II[*+]\0|MM\0[*+])/.test(start)) return 'tiff';
  if (start.startsWith('ftyp', 4)) {
    // AVIF and HEIC share a container. It lists what can read it: the main brand, a version number,
    // and then the other brands.
    const brands = start.slice(8, file.readUInt32BE(0)).match(/[^]{4}/g) ?? [];
    if (brands.some(brand => /^avi[fs]$/.test(brand))) return 'avif';
    if (brands.some(brand => /^(he[iv][cxms]|mif1|msf1)$/.test(brand))) return 'heic';
    return undefined;
  }
  // Viewers accept some other bytes in front of a PDF, and mail programs do put them there.
  return start.includes('%PDF-') ? 'pdf' : undefined;
}
