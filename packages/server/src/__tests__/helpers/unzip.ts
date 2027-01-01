import { crc32, inflateRawSync } from 'node:zlib';

/**
 * The files in a ZIP file, read as strictly as programs for it do: by the list at its end, each up to
 * its last block, and with the right checksum. `unzipSync` of `fflate` lets all kinds of damage pass.
 */
export function unzip(zip: Buffer): Record<string, Buffer> {
  const files: Record<string, Buffer> = {};
  const end = zip.subarray(-22);
  let at = end.readUInt32LE(16);
  for (let left = end.readUInt16LE(10); left > 0; left -= 1) {
    const [name, extra, comment] = [28, 30, 32].map(offset => zip.readUInt16LE(at + offset));
    const path = zip.toString('utf8', at + 46, at + 46 + name);
    const header = zip.readUInt32LE(at + 42);
    const from = header + 30 + zip.readUInt16LE(header + 26) + zip.readUInt16LE(header + 28);
    const content = inflateRawSync(zip.subarray(from, from + zip.readUInt32LE(at + 20)));
    if (crc32(content) !== zip.readUInt32LE(at + 16)) {
      throw new Error(`${path} is damaged`);
    }
    files[path] = content;
    at += 46 + name + extra + comment;
  }
  return files;
}
