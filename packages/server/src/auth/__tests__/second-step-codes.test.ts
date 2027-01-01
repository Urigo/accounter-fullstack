import { describe, expect, it } from 'vitest';
import { newRecoveryCode, readRecoveryCode } from '../secrets.js';
import {
  findTotpStep,
  newTotpSecret,
  toBase32,
  totpAddress,
  totpCode,
  totpStepAt,
} from '../totp.js';

describe('the codes of an authenticator app', () => {
  // Appendix B of RFC 6238, whose codes have eight digits: an app shows the last six.
  const secret = Buffer.from('12345678901234567890');
  it.each([
    [59, '287082'],
    [1_111_111_109, '081804'],
    [1_111_111_111, '050471'],
    [1_234_567_890, '005924'],
    [2_000_000_000, '279037'],
    [20_000_000_000, '353130'],
  ])('are those of the standard at %i seconds', (seconds, code) => {
    expect(totpCode(secret, totpStepAt(seconds * 1000))).toBe(code);
  });

  it('count for the step they are of, and for a clock that is half a minute off', () => {
    const now = Date.UTC(2027, 0, 1, 12, 0, 10);
    const step = totpStepAt(now);
    const found = (offset: number) => findTotpStep(secret, totpCode(secret, step + offset), now);
    expect([-2, -1, 0, 1, 2].map(found)).toEqual([null, step - 1, step, step + 1, null]);
    expect(findTotpStep(newTotpSecret(), totpCode(secret, step), now)).toBeNull();
  });

  it('are set up with an address that apps understand', () => {
    // Section 10 of RFC 4648.
    expect(['', 'f', 'fo', 'foo', 'foob', 'fooba', 'foobar'].map(s => toBase32(Buffer.from(s)))).toEqual(
      ['', 'MY', 'MZXQ', 'MZXW6', 'MZXW6YQ', 'MZXW6YTB', 'MZXW6YTBOI'],
    );
    expect(totpAddress(secret, 'dana+books@example.com')).toBe(
      'otpauth://totp/Accounter:dana%2Bbooks%40example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Accounter',
    );
  });
});

describe('a recovery code', () => {
  it('is read back however somebody types it', () => {
    const code = newRecoveryCode();
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(newRecoveryCode()).not.toBe(code);
    expect(readRecoveryCode(code)).toBe(code);
    expect(readRecoveryCode(` ${code.toLowerCase().replaceAll('-', ' ')} `)).toBe(code);
    expect(readRecoveryCode('oil0-abcd-efgh-jkmn')).toBe('0110-ABCD-EFGH-JKMN');
  });

  it('is nothing else', () => {
    for (const typed of ['', '123456', 'ABCD-EFGH-JKMN', 'ABCD-EFGH-JKMN-PQRU', 'ABCD-EFGH-JKMN-PQRST']) {
      expect(readRecoveryCode(typed), typed).toBeNull();
    }
  });
});
