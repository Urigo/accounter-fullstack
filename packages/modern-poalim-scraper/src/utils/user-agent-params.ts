// Pure computation behind the user-agent override: no Playwright, no I/O. `playwright-browser.ts`
// only fetches the inputs and sends the result over CDP.
//
// Based on the code from "puppeteer-extra-plugin-stealth":
// https://github.com/berstend/puppeteer-extra/blob/master/packages/puppeteer-extra-plugin-stealth/evasions/user-agent-override/index.js

export interface UserAgentBrand {
  brand: string;
  version: string;
}

export interface UserAgentMetadata {
  brands: UserAgentBrand[];
  /** The full-version counterpart of `brands`, as `Sec-CH-UA-Full-Version-List` carries it. */
  fullVersionList: UserAgentBrand[];
  fullVersion: string;
  platform: string;
  platformVersion: string;
  architecture: string;
  model: string;
  mobile: boolean;
}

/** Parameters of the CDP command `Network.setUserAgentOverride`. */
export interface UserAgentOverrideParams {
  userAgent: string;
  /** Value of `navigator.platform`. */
  platform: string;
  userAgentMetadata: UserAgentMetadata;
}

// Chromium shuffles the order of the three brand entries by the major version.
const BRAND_ORDERS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
] as const;
const GREASE_CHARS = [' ', ' ', ';'] as const;

function getBrands(major: string): UserAgentBrand[] {
  const order = BRAND_ORDERS[Number(major) % BRAND_ORDERS.length] ?? BRAND_ORDERS[0];
  const brands: UserAgentBrand[] = [];
  brands[order[0]] = {
    brand: `${GREASE_CHARS[order[0]]}Not${GREASE_CHARS[order[1]]}A${GREASE_CHARS[order[2]]}Brand`,
    version: '99',
  };
  brands[order[1]] = { brand: 'Chromium', version: major };
  brands[order[2]] = { brand: 'Google Chrome', version: major };
  return brands;
}

/**
 * `brands` with the full versions Chrome reports for them (`getHighEntropyValues(['fullVersionList'])`
 * and `Sec-CH-UA-Full-Version-List`): the real brands carry the full version, the grease brand
 * `<version>.0.0.0`.
 */
function getFullVersionList(brands: UserAgentBrand[], fullVersion: string): UserAgentBrand[] {
  return brands.map(({ brand, version }) => ({
    brand,
    version: brand === 'Chromium' || brand === 'Google Chrome' ? fullVersion : `${version}.0.0.0`,
  }));
}

/** The platform tokens of Chrome's reduced user agent: frozen, whatever the real OS version. */
const REDUCED_PLATFORM_TOKENS: Partial<Record<string, string>> = {
  win32: 'Windows NT 10.0; Win64; x64',
  darwin: 'Macintosh; Intel Mac OS X 10_15_7',
};
const REDUCED_LINUX_TOKEN = 'X11; Linux x86_64';

/**
 * The user agent a (non-headless) Chrome sends by default. Since Chrome's user-agent reduction it
 * is fully determined by the platform and the major version: the platform token is frozen and the
 * version is `<major>.0.0.0`. Headless Chrome sends the same with `HeadlessChrome` in place of
 * `Chrome`, which `buildUserAgentOverride` rewrites anyway, so this is the form to feed it.
 *
 * @param browserVersion The browser's version (see `buildUserAgentOverride` for the accepted forms).
 * @param platform Node's `process.platform` of the machine the browser runs on.
 * @returns undefined when `browserVersion` carries no version.
 */
export function defaultChromeUserAgent(
  browserVersion: string,
  platform: string,
): string | undefined {
  const major = browserVersion.match(/(\d+)(?:\.\d+)*/)?.[1];
  if (major === undefined) {
    return undefined;
  }
  const token = REDUCED_PLATFORM_TOKENS[platform] ?? REDUCED_LINUX_TOKEN;
  return `Mozilla/5.0 (${token}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

function getPlatform(ua: string, extended: boolean): string {
  if (ua.includes('Mac OS X')) {
    return extended ? 'Mac OS X' : 'MacIntel';
  }
  if (ua.includes('Android')) {
    return 'Android';
  }
  if (ua.includes('Linux')) {
    return 'Linux';
  }
  return extended ? 'Windows' : 'Win32';
}

function getPlatformVersion(ua: string): string {
  if (ua.includes('Mac OS X ')) {
    return ua.match(/Mac OS X ([^)]+)/)?.[1] ?? '';
  }
  if (ua.includes('Android ')) {
    return ua.match(/Android ([^;]+)/)?.[1] ?? '';
  }
  if (ua.includes('Windows ')) {
    return ua.match(/Windows .*?([\d.]+);?/)?.[1] ?? '';
  }
  return '';
}

/**
 * Builds the `Network.setUserAgentOverride` parameters that make a (headless) Chrome look like a
 * regular desktop Chrome: `HeadlessChrome` becomes `Chrome`, a Linux user agent becomes Windows, and
 * the client-hint metadata (brands, platform, ...) is derived from the same user agent so the two
 * never disagree.
 *
 * The client hints carry a full version (`fullVersion`, and the `fullVersionList` built from it and
 * `brands`). It is the one in the user agent's `Chrome/` token, except that Chrome's own user agent
 * is reduced (`Chrome/158.0.0.0`) while its client hints carry the real build: when the token is
 * such a reduced version of the browser's own major, the browser's full version is used instead.
 *
 * @param userAgent The user agent the browser would send now (the configured one, if any, otherwise
 *   the real one).
 * @param browserVersion The browser's version: the full version of a reduced `Chrome/158.0.0.0`
 *   token, and the version itself when `userAgent` carries no `Chrome/x.y` token. Accepts
 *   `Chrome/158.0.1.2`, `HeadlessChrome/158.0.1.2` or a bare `158.0.1.2`.
 */
export function buildUserAgentOverride(
  userAgent: string,
  browserVersion: string,
): UserAgentOverrideParams {
  let ua = userAgent.replace('HeadlessChrome/', 'Chrome/');

  if (ua.includes('Linux') && !ua.includes('Android')) {
    ua = ua.replace(/\(([^)]+)\)/, '(Windows NT 10.0; Win64; x64)');
  }

  const browserFullVersion = browserVersion.match(/(\d+(?:\.\d+)*)/)?.[1];
  const tokenVersion = ua.includes('Chrome/') ? ua.match(/Chrome\/([\d.]+)/)?.[1] : undefined;
  const isReducedToken =
    tokenVersion !== undefined &&
    browserFullVersion !== undefined &&
    tokenVersion === `${browserFullVersion.split('.')[0]}.0.0.0`;
  const fullVersion =
    (isReducedToken ? browserFullVersion : (tokenVersion ?? browserFullVersion)) ?? '0.0';
  const mobile = ua.includes('Android');
  const brands = getBrands(fullVersion.split('.')[0] ?? '0');

  return {
    userAgent: ua,
    platform: getPlatform(ua, false),
    userAgentMetadata: {
      brands,
      fullVersionList: getFullVersionList(brands, fullVersion),
      fullVersion,
      platform: getPlatform(ua, true),
      platformVersion: getPlatformVersion(ua),
      architecture: mobile ? '' : 'x86',
      model: mobile ? (ua.match(/Android.*?;\s([^)]+)/)?.[1] ?? '') : '',
      mobile,
    },
  };
}
