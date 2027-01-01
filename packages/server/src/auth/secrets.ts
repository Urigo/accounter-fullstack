import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** What keys and tokens for programs start with, so that people and secret scanners know one. */
export const API_KEY_PREFIX = 'acct_key_';
export const ACCESS_TOKEN_PREFIX = 'acct_pat_';

/** A random secret of 256 bits, safe in a URL, a header and a cookie. */
export function newSecret(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * What the database keeps of a secret. One made by `newSecret` cannot be guessed, so a plain
 * SHA-256 protects it; a password would need a slow, salted hash.
 */
export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

/** The end of a key or token: enough for its owner to tell it from their others, and of no use. */
export function hintOf(secret: string): string {
  return secret.slice(-4);
}

/** Compares two secrets without the time it takes telling how much of them is alike. */
export function isSameSecret(one: string, other: string): boolean {
  return timingSafeEqual(
    createHash('sha256').update(one).digest(),
    createHash('sha256').update(other).digest(),
  );
}

/** Digits and capitals that stay apart when somebody copies them from paper: no I, L, O or U. */
const RECOVERY_CODE_CHARACTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const inGroupsOfFour = (characters: string) => characters.replace(/(?<=^(?:.{4})+)(?=.)/g, '-');

/** A code for when the authenticator app is lost: 80 random bits, short enough to type. */
export function newRecoveryCode(): string {
  // 256 is a multiple of 32, so each character is as likely as the others.
  const characters = Array.from(randomBytes(16), byte => RECOVERY_CODE_CHARACTERS[byte % 32]);
  return inGroupsOfFour(characters.join(''));
}

/** The code that somebody typed, as {@link newRecoveryCode} wrote it. Null when it cannot be one. */
export function readRecoveryCode(typed: string): string | null {
  const characters = typed
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  const isOne =
    characters.length === 16 &&
    [...characters].every(character => RECOVERY_CODE_CHARACTERS.includes(character));
  return isOne ? inGroupsOfFour(characters) : null;
}
