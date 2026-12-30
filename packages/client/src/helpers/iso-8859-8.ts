const REPLACEMENT = '?'.charCodeAt(0);

let byteByCodeUnit: Uint8Array | undefined;

/** Browsers decode this code page but do not encode it, so the table is read back from the decoder. */
function getByteByCodeUnit(): Uint8Array {
  if (!byteByCodeUnit) {
    byteByCodeUnit = new Uint8Array(0x1_00_00).fill(REPLACEMENT);
    const decoder = new TextDecoder('iso-8859-8');
    for (let byte = 0; byte < 256; byte++) {
      const character = decoder.decode(Uint8Array.of(byte));
      // The bytes this code page leaves undefined all decode to U+FFFD.
      if (character !== '\uFFFD') {
        byteByCodeUnit[character.charCodeAt(0)] = byte;
      }
    }
  }
  return byteByCodeUnit;
}

/**
 * Encodes text as ISO-8859-8 (Hebrew, one byte per character), the encoding of the uniform format
 * files. A character the code page does not have becomes `?`, one per UTF-16 code unit, so a field's
 * width in bytes stays its length in the text.
 */
export function encodeIso88598(text: string): Uint8Array<ArrayBuffer> {
  const table = getByteByCodeUnit();
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index++) {
    bytes[index] = table[text.charCodeAt(index)];
  }
  return bytes;
}
