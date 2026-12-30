import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { authErrorText } from '../auth-error-text.js';

/** The server's refusals. The client words each one itself, in the person's language. */
const SERVER_CODES = path.resolve(
  import.meta.dirname,
  '../../../../server/src/auth/sign-in-error.ts',
);

describe('authErrorText', () => {
  it('has words of its own for every refusal of the server', () => {
    const codes = [
      ...readFileSync(SERVER_CODES, 'utf8').matchAll(/^ {2}([A-Z][A-Z0-9_]+): /gm),
    ].map(([, code]) => code!);
    // The pattern still finds the codes in that file.
    expect(codes).toContain('REAUTH_REQUIRED');
    expect(codes.length).toBeGreaterThan(10);

    const unknown = authErrorText('SOMETHING_NEW');
    expect(
      codes.filter(code => authErrorText(code) === unknown),
      'add these to helpers/auth-error-text.ts',
    ).toEqual([]);
  });

  it('tells of a code it does not know, or a word every object has, as a problem of ours', () => {
    expect(authErrorText('SOMETHING_NEW')).toBe(
      'Signing in is not possible right now. Try again in a minute.',
    );
    expect(authErrorText('toString')).toBe(authErrorText('SOMETHING_NEW'));
  });
});
