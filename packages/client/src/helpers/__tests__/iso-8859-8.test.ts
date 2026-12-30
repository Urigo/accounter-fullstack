import { describe, expect, it } from 'vitest';
import { encodeIso88598 } from '../iso-8859-8.js';

const bytesOf = (text: string) => [...encodeIso88598(text)];

describe('encodeIso88598', () => {
  it('writes Hebrew letters as 0xE0 to 0xFA, in alphabet order', () => {
    expect(bytesOf('אבגדהוזחטיךכלםמןנסעףפץצקרשת')).toEqual(
      Array.from({ length: 27 }, (_, index) => 0xe0 + index),
    );
  });

  it('keeps ASCII and line breaks as they are', () => {
    expect(bytesOf('A100 -12.50\r\n')).toEqual([
      0x41, 0x31, 0x30, 0x30, 0x20, 0x2d, 0x31, 0x32, 0x2e, 0x35, 0x30, 0x0d, 0x0a,
    ]);
  });

  it('writes one ? for each code unit the code page does not have, so columns stay aligned', () => {
    const text = 'א״ב₪–😀\uFFFDת';
    const bytes = bytesOf(text);
    expect(bytes).toHaveLength(text.length);
    expect(bytes).toEqual([0xe0, 0x3f, 0xe1, 0x3f, 0x3f, 0x3f, 0x3f, 0x3f, 0xfa]);
  });

  it('gives back every byte the code page defines', () => {
    const decoder = new TextDecoder('iso-8859-8');
    const defined = Array.from({ length: 256 }, (_, byte) => byte).filter(
      byte => decoder.decode(Uint8Array.of(byte)) !== '\uFFFD',
    );
    expect(defined.length).toBeGreaterThan(200);
    expect(bytesOf(decoder.decode(Uint8Array.from(defined)))).toEqual(defined);
  });
});
