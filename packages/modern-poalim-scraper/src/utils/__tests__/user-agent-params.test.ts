import { describe, expect, it } from 'vitest';
import { buildUserAgentOverride } from '../user-agent-params.js';

const LINUX_CHROME =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.7000.1 Safari/537.36';
const LINUX_HEADLESS = LINUX_CHROME.replace('Chrome/', 'HeadlessChrome/');
const WINDOWS_CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.7000.1 Safari/537.36';
const MAC_CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.7000.1 Safari/537.36';
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.7000.1 Mobile Safari/537.36';

const WINDOWS_METADATA = {
  platform: 'Windows',
  platformVersion: '10.0',
  architecture: 'x86',
  model: '',
  mobile: false,
};

describe('buildUserAgentOverride: platform', () => {
  it.each([
    {
      name: 'Linux becomes Windows',
      ua: LINUX_CHROME,
      expected: {
        userAgent: WINDOWS_CHROME,
        platform: 'Win32',
        metadata: WINDOWS_METADATA,
      },
    },
    {
      name: 'HeadlessChrome is replaced by Chrome (and Linux by Windows)',
      ua: LINUX_HEADLESS,
      expected: {
        userAgent: WINDOWS_CHROME,
        platform: 'Win32',
        metadata: WINDOWS_METADATA,
      },
    },
    {
      name: 'Windows stays as it is',
      ua: WINDOWS_CHROME,
      expected: {
        userAgent: WINDOWS_CHROME,
        platform: 'Win32',
        metadata: WINDOWS_METADATA,
      },
    },
    {
      name: 'Mac',
      ua: MAC_CHROME,
      expected: {
        userAgent: MAC_CHROME,
        platform: 'MacIntel',
        metadata: {
          platform: 'Mac OS X',
          platformVersion: '10_15_7',
          architecture: 'x86',
          model: '',
          mobile: false,
        },
      },
    },
    {
      name: 'Android (mobile, not rewritten to Windows)',
      ua: ANDROID_CHROME,
      expected: {
        userAgent: ANDROID_CHROME,
        platform: 'Android',
        metadata: {
          platform: 'Android',
          platformVersion: '13',
          architecture: '',
          model: 'Pixel 7',
          mobile: true,
        },
      },
    },
  ])('$name', ({ ua, expected }) => {
    const result = buildUserAgentOverride(ua, 'Chrome/1.0.0.0');

    expect(result).toEqual({
      userAgent: expected.userAgent,
      platform: expected.platform,
      userAgentMetadata: {
        brands: expect.any(Array),
        fullVersion: '158.0.7000.1',
        ...expected.metadata,
      },
    });
  });

  it('keeps the rest of a Windows user agent untouched', () => {
    const ua = LINUX_HEADLESS.replace('Safari/537.36', 'Safari/537.36 Edg/1');
    expect(buildUserAgentOverride(ua, '').userAgent).toBe(WINDOWS_CHROME + ' Edg/1');
  });
});

describe('buildUserAgentOverride: version', () => {
  const NO_CHROME_TOKEN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Gecko/20100101';

  it.each([
    { name: 'the user agent', ua: LINUX_CHROME, browserVersion: 'Chrome/1.2.3.4', expected: '158.0.7000.1' },
    { name: 'a Puppeteer-style version', ua: NO_CHROME_TOKEN, browserVersion: 'HeadlessChrome/140.0.1.2', expected: '140.0.1.2' },
    { name: 'a Chrome/ version', ua: NO_CHROME_TOKEN, browserVersion: 'Chrome/141.0.3.4', expected: '141.0.3.4' },
    { name: 'a bare Playwright-style version', ua: NO_CHROME_TOKEN, browserVersion: '142.0.5.6', expected: '142.0.5.6' },
    { name: 'a placeholder when nothing parses', ua: NO_CHROME_TOKEN, browserVersion: '', expected: '0.0' },
  ])('reads the full version from $name', ({ ua, browserVersion, expected }) => {
    const { userAgentMetadata } = buildUserAgentOverride(ua, browserVersion);

    expect(userAgentMetadata.fullVersion).toBe(expected);
    const major = expected.split('.')[0];
    expect(userAgentMetadata.brands).toEqual(
      expect.arrayContaining([
        { brand: 'Chromium', version: major },
        { brand: 'Google Chrome', version: major },
      ]),
    );
  });

  it('prefers the user agent version over the browser version when both exist', () => {
    const { userAgentMetadata } = buildUserAgentOverride(MAC_CHROME, '999.0.0.0');
    expect(userAgentMetadata.fullVersion).toBe('158.0.7000.1');
  });
});

describe('buildUserAgentOverride: brands', () => {
  // The three entries are shuffled by `major % 6`; the grey-listed brand always has version 99.
  it.each([
    { major: 120, grease: ' Not A;Brand', order: ['grease', 'Chromium', 'Google Chrome'] },
    { major: 121, grease: ' Not;A Brand', order: ['grease', 'Google Chrome', 'Chromium'] },
    { major: 122, grease: ' Not A;Brand', order: ['Chromium', 'grease', 'Google Chrome'] },
    { major: 123, grease: ' Not;A Brand', order: ['Google Chrome', 'grease', 'Chromium'] },
    { major: 124, grease: ';Not A Brand', order: ['Chromium', 'Google Chrome', 'grease'] },
    { major: 125, grease: ';Not A Brand', order: ['Google Chrome', 'Chromium', 'grease'] },
    { major: 126, grease: ' Not A;Brand', order: ['grease', 'Chromium', 'Google Chrome'] },
  ])('orders the brands for Chrome $major', ({ major, grease, order }) => {
    const ua = WINDOWS_CHROME.replace('158.0.7000.1', `${major}.0.0.0`);
    const { brands } = buildUserAgentOverride(ua, '').userAgentMetadata;

    expect(brands).toEqual(
      order.map((name) =>
        name === 'grease'
          ? { brand: grease, version: '99' }
          : { brand: name, version: String(major) },
      ),
    );
  });
});

describe('buildUserAgentOverride: platform details', () => {
  it('has an empty platform version when the user agent carries none', () => {
    const ua = 'Mozilla/5.0 (Windows) Chrome/150.0.0.0';
    expect(buildUserAgentOverride(ua, '').userAgentMetadata.platformVersion).toBe('');
  });

  it('has an empty model when an Android user agent names none', () => {
    const ua = 'Mozilla/5.0 (Linux; Android 12; ) Chrome/150.0.0.0 Mobile';
    const { userAgentMetadata } = buildUserAgentOverride(ua, '');
    expect(userAgentMetadata.mobile).toBe(true);
    expect(userAgentMetadata.model).toBe('');
    expect(userAgentMetadata.platformVersion).toBe('12');
  });

  it('is serialisable: no undefined fields', () => {
    for (const ua of [LINUX_CHROME, MAC_CHROME, ANDROID_CHROME, 'something else']) {
      const result = buildUserAgentOverride(ua, '');
      expect(JSON.parse(JSON.stringify(result))).toEqual(result);
    }
  });
});
