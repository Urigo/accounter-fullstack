import { describe, expect, it } from 'vitest';
import { buildUserAgentOverride, defaultChromeUserAgent } from '../user-agent-params.js';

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
        fullVersionList: expect.any(Array),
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
    {
      name: 'the user agent',
      ua: LINUX_CHROME,
      browserVersion: 'Chrome/1.2.3.4',
      expected: '158.0.7000.1',
    },
    {
      name: 'a HeadlessChrome/ version',
      ua: NO_CHROME_TOKEN,
      browserVersion: 'HeadlessChrome/140.0.1.2',
      expected: '140.0.1.2',
    },
    {
      name: 'a Chrome/ version',
      ua: NO_CHROME_TOKEN,
      browserVersion: 'Chrome/141.0.3.4',
      expected: '141.0.3.4',
    },
    {
      name: 'a bare Playwright-style version',
      ua: NO_CHROME_TOKEN,
      browserVersion: '142.0.5.6',
      expected: '142.0.5.6',
    },
    {
      name: 'a placeholder when nothing parses',
      ua: NO_CHROME_TOKEN,
      browserVersion: '',
      expected: '0.0',
    },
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
      order.map(name =>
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

describe('buildUserAgentOverride: fullVersionList', () => {
  const GREASE_VERSION = '99.0.0.0';

  it('mirrors brands, with the full version for the real brands and 99.0.0.0 for the grease brand', () => {
    const { brands, fullVersionList, fullVersion } = buildUserAgentOverride(
      WINDOWS_CHROME,
      '',
    ).userAgentMetadata;

    expect(fullVersion).toBe('158.0.7000.1');
    expect(fullVersionList.map(({ brand }) => brand)).toEqual(brands.map(({ brand }) => brand));
    expect(fullVersionList).toEqual(
      brands.map(({ brand }) => ({
        brand,
        version:
          brand === 'Chromium' || brand === 'Google Chrome' ? '158.0.7000.1' : GREASE_VERSION,
      })),
    );
  });

  it('agrees with a configured user agent of another major than the browser', () => {
    // A configured Chrome 100 on a Chrome 158 browser: nothing may say 158.
    const ua = LINUX_CHROME.replace('158.0.7000.1', '100.0.0.0');
    const { brands, fullVersionList } = buildUserAgentOverride(
      ua,
      '158.0.7000.1',
    ).userAgentMetadata;

    expect(brands).toContainEqual({ brand: 'Chromium', version: '100' });
    expect(fullVersionList).toContainEqual({ brand: 'Chromium', version: '100.0.0.0' });
    expect(fullVersionList).toContainEqual({ brand: 'Google Chrome', version: '100.0.0.0' });
    expect(JSON.stringify(fullVersionList)).not.toContain('158');
  });

  it('keeps the brand order of brands', () => {
    for (const major of [120, 121, 122, 123, 124, 125]) {
      const ua = WINDOWS_CHROME.replace('158.0.7000.1', `${major}.0.0.0`);
      const { brands, fullVersionList } = buildUserAgentOverride(ua, '').userAgentMetadata;
      expect(fullVersionList.map(({ brand }) => brand)).toEqual(brands.map(({ brand }) => brand));
    }
  });

  it("takes the browser's build for Chrome's reduced user agent, as real Chrome's hints do", () => {
    const reduced = LINUX_HEADLESS.replace('158.0.7000.1', '158.0.0.0');

    const { userAgent, userAgentMetadata } = buildUserAgentOverride(reduced, '158.0.7000.1');

    // The user agent string stays reduced; only the client hints carry the build.
    expect(userAgent).toContain('Chrome/158.0.0.0');
    expect(userAgentMetadata.fullVersion).toBe('158.0.7000.1');
    expect(userAgentMetadata.fullVersionList).toContainEqual({
      brand: 'Chromium',
      version: '158.0.7000.1',
    });
  });

  it('does not take the browser build for a reduced token of another major', () => {
    const reduced = LINUX_CHROME.replace('158.0.7000.1', '120.0.0.0');

    const { userAgentMetadata } = buildUserAgentOverride(reduced, '158.0.7000.1');

    expect(userAgentMetadata.fullVersion).toBe('120.0.0.0');
  });

  it('falls back to the browser version when the user agent has no Chrome token', () => {
    const { userAgentMetadata } = buildUserAgentOverride(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Gecko/20100101',
      '141.0.3.4',
    );

    expect(userAgentMetadata.fullVersionList).toContainEqual({
      brand: 'Google Chrome',
      version: '141.0.3.4',
    });
  });
});

describe('defaultChromeUserAgent', () => {
  it.each([
    {
      platform: 'linux',
      token: 'X11; Linux x86_64',
    },
    {
      platform: 'win32',
      token: 'Windows NT 10.0; Win64; x64',
    },
    {
      platform: 'darwin',
      token: 'Macintosh; Intel Mac OS X 10_15_7',
    },
    {
      // Anything else (freebsd, android, ...) gets the Linux token.
      platform: 'freebsd',
      token: 'X11; Linux x86_64',
    },
  ])('builds the reduced Chrome user agent for $platform', ({ platform, token }) => {
    expect(defaultChromeUserAgent('158.0.8127.36', platform)).toBe(
      `Mozilla/5.0 (${token}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36`,
    );
  });

  it.each([
    { name: 'a bare version', version: '159.0.1.2', major: '159' },
    { name: 'a Chrome/ version', version: 'Chrome/160.0.3.4', major: '160' },
    { name: 'a HeadlessChrome/ version', version: 'HeadlessChrome/161.0.5.6', major: '161' },
    { name: 'a version with one number only', version: '162', major: '162' },
  ])('takes the major version from $name', ({ version, major }) => {
    expect(defaultChromeUserAgent(version, 'linux')).toContain(` Chrome/${major}.0.0.0 `);
  });

  it('has no user agent when the browser version carries no number', () => {
    expect(defaultChromeUserAgent('', 'linux')).toBeUndefined();
    expect(defaultChromeUserAgent('unknown', 'win32')).toBeUndefined();
  });

  it('is what Chrome sends: equal to the headless one once HeadlessChrome becomes Chrome', () => {
    // The headless user agent of Chrome 158 on Linux, as measured.
    const headless =
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.0.0 Safari/537.36';

    expect(defaultChromeUserAgent('158.0.8127.36', 'linux')).toBe(
      headless.replace('HeadlessChrome/', 'Chrome/'),
    );
  });

  it.each(['linux', 'win32', 'darwin'])(
    'goes through the rewrite on %s: Windows (or Mac) Chrome, hints with the real build',
    platform => {
      const ua = defaultChromeUserAgent('158.0.8127.36', platform) as string;

      const {
        userAgent,
        platform: navigatorPlatform,
        userAgentMetadata,
      } = buildUserAgentOverride(ua, '158.0.8127.36');

      expect(userAgent).not.toContain('Linux');
      expect(userAgent).toContain('Chrome/158.0.0.0');
      expect(navigatorPlatform).toBe(platform === 'darwin' ? 'MacIntel' : 'Win32');
      expect(userAgentMetadata.fullVersion).toBe('158.0.8127.36');
      expect(userAgentMetadata.fullVersionList).toContainEqual({
        brand: 'Google Chrome',
        version: '158.0.8127.36',
      });
    },
  );
});
