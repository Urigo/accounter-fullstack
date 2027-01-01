import { createHmac, randomBytes } from 'node:crypto';
import { isSameSecret } from './secrets.js';

/**
 * The codes of an authenticator app: time-based one-time passwords (RFC 6238). Both sides know a
 * secret and make the same code from it and the time. SHA-1, six digits and 30 seconds are what
 * every app uses, whatever else an address asks for. That SHA-1 has collisions does not matter here.
 */
const STEP_SECONDS = 30;
const DIGITS = 6;
/** How many steps the clock of a phone may be ahead or behind. */
const TOLERANCE = 1;

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** 160 random bits, the length RFC 4226 recommends. */
export const newTotpSecret = (): Buffer => randomBytes(20);

/** A secret the way apps take it when somebody types it in. */
export function toBase32(secret: Uint8Array): string {
  const bits = Array.from(secret, byte => byte.toString(2).padStart(8, '0')).join('');
  return (bits.match(/.{1,5}/g) ?? [])
    .map(group => BASE32[Number.parseInt(group.padEnd(5, '0'), 2)])
    .join('');
}

/** What the QR code says. `account` is how the app names the entry, beside "Accounter". */
export function totpAddress(secret: Uint8Array, account: string): string {
  const issuer = 'Accounter';
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  return `otpauth://totp/${label}?secret=${toBase32(secret)}&issuer=${encodeURIComponent(issuer)}`;
}

export const totpStepAt = (time: number): number => Math.floor(time / 1000 / STEP_SECONDS);

export function totpCode(secret: Uint8Array, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  const number = (mac.readUInt32BE(offset) & 0x7f_ff_ff_ff) % 10 ** DIGITS;
  return String(number).padStart(DIGITS, '0');
}

/** The time step that a typed code is of, or null when it is of none that counts now. */
export function findTotpStep(
  secret: Uint8Array,
  code: string,
  now: number = Date.now(),
): number | null {
  // Apps show a code as two groups of three.
  const digits = code.replace(/\s/g, '');
  const current = totpStepAt(now);
  const steps = Array.from({ length: 2 * TOLERANCE + 1 }, (_, i) => current - TOLERANCE + i);
  return steps.find(step => isSameSecret(totpCode(secret, step), digits)) ?? null;
}
