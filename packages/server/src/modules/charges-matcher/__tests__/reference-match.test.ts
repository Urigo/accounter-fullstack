import { describe, expect, it } from 'vitest';
import {
  applyReferenceMatch,
  findReferencedSerialNumber,
} from '../helpers/reference-match.helper.js';

describe('Reference Match', () => {
  describe('findReferencedSerialNumber', () => {
    const swiftText = 'Swift Fee: ACME INC 1234500678AB';

    it.each([
      ['a bare number', `${swiftText} INV 10010`, '10010'],
      ['a number glued to letters', `${swiftText} INV10010`, '10010'],
      ['a number after a hash', `${swiftText} #10010 NOV`, '10010'],
      ['a number between slashes', `${swiftText} /INV/10010/`, '10010'],
      ['leading zeros in the text', `${swiftText} INVOICE 0010010`, '10010'],
      ['leading zeros in the serial number', `${swiftText} INVOICE 10010`, '0010010'],
      ['a serial number with letters', `${swiftText} inv-2026-07 license`, 'INV-2026-07'],
    ])('finds %s', (_name, text, serialNumber) => {
      expect(findReferencedSerialNumber(text, [serialNumber])).toBe(serialNumber);
    });

    it.each([
      ['a number inside a longer number', `${swiftText} REF 9581003`, '5810'],
      ['a number inside the transfer reference', swiftText, '500678'],
      ['a longer number in the text', `${swiftText} INV 100100`, '10010'],
      ['a date', `${swiftText} /RFB/PAYMENT OF 26/12/2022`, '2022'],
      ['an ISO date', `${swiftText} PAID 2022-12-26`, '2022'],
      ['a short number', `${swiftText} INV 123`, '123'],
      ['a short number behind zeros', `${swiftText} INV 0007`, '0007'],
      ['a word without digits', `${swiftText} LICENSE`, 'LICENSE'],
      ['a lettered serial inside a longer word', `${swiftText} XINV-2026-07`, 'INV-2026-07'],
    ])('does not find %s', (_name, text, serialNumber) => {
      expect(findReferencedSerialNumber(text, [serialNumber])).toBeNull();
    });

    it('returns the serial number the text names, out of several', () => {
      expect(findReferencedSerialNumber(`${swiftText} INV 10011`, ['10010', '10011'])).toBe(
        '10011',
      );
    });

    it('treats regex characters in a serial number as text', () => {
      expect(findReferencedSerialNumber('PAYMENT A.100+', ['A.100+'])).toBe('A.100+');
      expect(findReferencedSerialNumber('PAYMENT AX100', ['A.100'])).toBeNull();
    });

    it('finds nothing without text or serial numbers', () => {
      expect(findReferencedSerialNumber('', ['10010'])).toBeNull();
      expect(findReferencedSerialNumber(null, ['10010'])).toBeNull();
      expect(findReferencedSerialNumber('INV 10010', [])).toBeNull();
    });
  });

  describe('applyReferenceMatch', () => {
    it('closes half the gap to 1.0', () => {
      expect(applyReferenceMatch(0.6)).toBe(0.8);
      expect(applyReferenceMatch(0.88)).toBe(0.94);
      expect(applyReferenceMatch(0)).toBe(0.5);
    });

    it('never passes 1.0', () => {
      expect(applyReferenceMatch(1)).toBe(1);
      expect(applyReferenceMatch(0.99)).toBeLessThanOrEqual(1);
    });
  });
});
