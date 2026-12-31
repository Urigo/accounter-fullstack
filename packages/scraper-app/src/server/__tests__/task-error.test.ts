import { describe, expect, it } from 'vitest';
import { OtpCancelledError, OtpTimeoutError } from '../otp-manager.js';
import { friendlyTaskError, technicalDetails } from '../task-error.js';

const named = (name: string, message: string) => Object.assign(new Error(message), { name });

describe('friendlyTaskError', () => {
  it.each([
    [
      'a Playwright timeout with its call log',
      named('TimeoutError', 'locator.click: Timeout 30000ms exceeded.\nCall log:\n  - waiting'),
      /^The website didn't reach the expected page in time\./,
    ],
    [
      'a timeout that kept only its message',
      new Error('page.waitForURL: Timeout 30000ms exceeded.'),
      /^The website didn't reach the expected page in time\./,
    ],
    [
      'a network failure',
      new Error('page.goto: net::ERR_INTERNET_DISCONNECTED at https://example.com'),
      /^Couldn't reach the website\./,
    ],
    ['a DNS failure', new Error('getaddrinfo ENOTFOUND example.com'), /^Couldn't reach the website\./],
    [
      'a closed browser',
      new Error('page.evaluate: Target page, context or browser has been closed'),
      /^The browser closed before the scrape finished\./,
    ],
    [
      'a failed login',
      new Error('Hapoalim login failed: Unknown Error'),
      /^Signing in didn't complete\./,
    ],
    [
      'data the schema rejects',
      new Error('Poalim accounts data failed schema validation: accounts[0].x: Required'),
      /^The website sent data in a format this app doesn't recognise/,
    ],
    [
      'a site that was asked too much',
      Object.assign(new Error('POST /services/x.ashx failed with status 429'), { status: 429 }),
      /^The website refused more requests for now \(HTTP 429\)\. Wait/,
    ],
    ['an unanswered SMS code', new OtpTimeoutError('poalim-1'), /^The SMS code was not entered in time/],
    ['a cancelled SMS code', new OtpCancelledError('poalim-1'), /^Entering the SMS code was cancelled/],
  ])('puts %s in plain words', (_case, error, expected) => {
    expect(friendlyTaskError(error)).toMatch(expected);
  });

  it('keeps a short single-line message of our own as written', () => {
    const message = 'Payoneer returned activity of an account other than the signed-in one';
    expect(friendlyTaskError(new Error(message))).toBe(message);
    expect(friendlyTaskError('plain string')).toBe('plain string');
  });

  it('replaces a long or multi-line message with a generic sentence', () => {
    expect(friendlyTaskError(new Error('first line\nsecond line'))).toBe(
      'Something went wrong during this scrape.',
    );
    expect(friendlyTaskError(new Error('x'.repeat(201)))).toBe(
      'Something went wrong during this scrape.',
    );
    expect(friendlyTaskError(new Error(''))).toBe('Something went wrong during this scrape.');
  });
});

describe('technicalDetails', () => {
  it('gives the stack, which opens with the name and the full message', () => {
    const error = new Error('locator.click: Timeout\nCall log:\n  - waiting');
    expect(technicalDetails(error)).toBe(error.stack);
    expect(technicalDetails(error)).toContain('Call log:');
  });

  it('puts the message first when the stack leaves it out', () => {
    const error = new Error('the message');
    error.stack = 'CustomError\n    at somewhere';
    expect(technicalDetails(error)).toBe('the message\nCustomError\n    at somewhere');
  });

  it('gives the message alone when there is no stack, and stringifies anything else', () => {
    const error = new Error('no stack');
    error.stack = undefined;
    expect(technicalDetails(error)).toBe('no stack');
    expect(technicalDetails(42)).toBe('42');
  });
});
