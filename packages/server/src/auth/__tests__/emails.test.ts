import { describe, expect, it } from 'vitest';
import {
  addEmailAddressEmail,
  authenticatorAppChangedEmail,
  confirmGoogleEmail,
  invitationEmail,
  recoveryCodesCreatedEmail,
  signInLinkEmail,
  signInMethodsChangedEmail,
} from '../emails.js';

const LINK = 'https://app.example.com/sign-in/email#token=abc&email=ada%40example.com';

describe('emails', () => {
  it.each([
    ['signInLinkEmail', signInLinkEmail({ to: 'ada@example.com', link: LINK, minutes: 15 })],
    ['confirmGoogleEmail', confirmGoogleEmail({ to: 'ada@example.com', link: LINK, minutes: 15 })],
    [
      'addEmailAddressEmail',
      addEmailAddressEmail({ to: 'ada@example.com', link: LINK, minutes: 15 }),
    ],
    [
      'invitationEmail',
      invitationEmail({ to: 'ada@example.com', businessName: 'Acme', link: LINK, days: 7 }),
    ],
    [
      'signInMethodsChangedEmail',
      signInMethodsChangedEmail({
        to: 'ada@example.com',
        change: 'added',
        method: { en: 'a passkey', he: 'מפתח כניסה' },
        accountUrl: LINK,
      }),
    ],
    [
      'authenticatorAppChangedEmail',
      authenticatorAppChangedEmail({ to: 'ada@example.com', change: 'replaced', accountUrl: LINK }),
    ],
    [
      'recoveryCodesCreatedEmail',
      recoveryCodesCreatedEmail({ to: 'ada@example.com', accountUrl: LINK }),
    ],
  ])('%s has its link in both languages, as text and as HTML', (_, email) => {
    expect(email.to).toBe('ada@example.com');
    expect(email.text.split(LINK)).toHaveLength(3);
    expect(email.html.split(LINK.replace('&', '&amp;'))).toHaveLength(3);
    expect(email.html).toContain('dir="ltr" lang="en"');
    expect(email.html).toContain('dir="rtl" lang="he"');
    // Nothing was left unfilled.
    expect(`${email.subject}${email.text}`).not.toMatch(/undefined|null|NaN|\[object/);
  });

  it('shows the name of a business as text, whatever it holds', () => {
    const businessName = `<a href="https://evil.example">Acme & Sons</a>`;
    const { html, subject } = invitationEmail({
      to: 'ada@example.com',
      businessName,
      link: LINK,
      days: 7,
    });
    expect(html).not.toContain('<a href="https://evil.example">');
    expect(html).toContain('Acme &amp; Sons');
    expect(subject).toContain(businessName);
  });
});
