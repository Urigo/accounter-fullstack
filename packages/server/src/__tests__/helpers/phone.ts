import { vi } from 'vitest';
import { totpCode, totpStepAt } from '../../auth/totp.js';
import type { TestBrowser } from './sign-in-app.js';

/** An app on a phone. It makes its codes from what the page showed, as the real ones do. */
export class Phone {
  private readonly secret: Buffer;

  constructor(address: string) {
    const typed = new URL(address).searchParams.get('secret')!;
    const bits = Array.from(typed, character =>
      'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(character).toString(2).padStart(5, '0'),
    ).join('');
    this.secret = Buffer.from(bits.match(/.{8}/g)!.map(byte => Number.parseInt(byte, 2)));
  }

  /** The code it shows now. */
  code = () => totpCode(this.secret, totpStepAt(Date.now()));

  /** The one after it, once that is there. */
  nextCode() {
    vi.setSystemTime(Date.now() + 30_000);
    return this.code();
  }
}

/**
 * Sets up an app in this browser. `path` is where: on the account page, or on the way in when nobody
 * signs in without one.
 */
export async function setUpPhone(
  browser: TestBrowser,
  path: '/auth/authenticator' | '/auth/second-step/authenticator' = '/auth/authenticator',
) {
  const { body } = await browser.post(`${path}/start`);
  const phone = new Phone(body.address);
  const { token } = body;
  const answer = await browser.post(`${path}/add`, { token, code: phone.nextCode() });
  return { phone, recoveryCodes: answer.body.recoveryCodes as string[] };
}
