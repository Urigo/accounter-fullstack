import { describe, expect, it } from 'vitest';
import {
  ACCESS_REQUEST_EMAIL,
  accessRequestLines,
  accessRequestMailto,
} from '../access-request.js';

function parse(mailto: string): { to: string; subject: string; body: string } {
  const [to, query] = mailto.slice('mailto:'.length).split('?');
  const params = Object.fromEntries(
    query.split('&').map(pair => {
      const [key, value] = pair.split('=');
      return [key, decodeURIComponent(value)];
    }),
  );
  return { to, subject: params.subject, body: params.body };
}

describe('accessRequestMailto', () => {
  it('addresses the request and asks for what opening a workspace needs', () => {
    const { to, subject, body } = parse(accessRequestMailto('en'));

    expect(to).toBe(ACCESS_REQUEST_EMAIL);
    expect(subject).toBe('Accounter access request');
    // One question a line, with the line breaks a mail program reads (CRLF).
    expect(body.split('\r\n')).toEqual([
      'Company name:',
      'Company number:',
      'Email address I will sign in with:',
      'Banks and cards the company uses:',
      'Our accountant (optional):',
      'Anything else:',
    ]);
  });

  it('fills in the address of someone who already signed in', () => {
    const { body } = parse(accessRequestMailto('en', 'dana+books@example.com'));
    expect(body).toContain('Email address I will sign in with: dana+books@example.com');
  });

  it('encodes everything, so no character of the message ends the link early', () => {
    const mailto = accessRequestMailto('he', 'a&b=c@example.com');
    const query = mailto.split('?')[1];

    expect(query.split('&')).toHaveLength(2);
    expect(mailto).not.toMatch(/[\s#]/);
    expect(parse(mailto).body).toContain('a&b=c@example.com');
  });

  it('writes the Hebrew request in Hebrew', () => {
    const { subject, body } = parse(accessRequestMailto('he'));
    expect(subject).toContain('Accounter');
    expect(body.split('\r\n')).toEqual(accessRequestLines('he'));
    expect(accessRequestLines('he')[0]).toBe('שם החברה:');
  });
});
