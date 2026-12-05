// Pure computation behind the user-agent override: no Puppeteer, no Playwright, no I/O. The
// transports (`user-agent-override.ts` for Puppeteer, `playwright-browser.ts` for Playwright) only
// fetch the inputs and send the result over CDP.
//
// Based on the code from "puppeteer-extra-plugin-stealth":
// https://github.com/berstend/puppeteer-extra/blob/master/packages/puppeteer-extra-plugin-stealth/evasions/user-agent-override/index.js

export interface UserAgentBrand {
  brand: string;
  version: string;
}

export interface UserAgentMetadata {
  brands: UserAgentBrand[];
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
 * @param userAgent The user agent the browser would send now (the configured one, if any, otherwise
 *   the real one).
 * @param browserVersion The browser's version, used only when `userAgent` carries no `Chrome/x.y`
 *   token. Accepts `Chrome/158.0.1.2`, `HeadlessChrome/158.0.1.2` or a bare `158.0.1.2`.
 */
export function buildUserAgentOverride(
  userAgent: string,
  browserVersion: string,
): UserAgentOverrideParams {
  let ua = userAgent.replace('HeadlessChrome/', 'Chrome/');

  if (ua.includes('Linux') && !ua.includes('Android')) {
    ua = ua.replace(/\(([^)]+)\)/, '(Windows NT 10.0; Win64; x64)');
  }

  const fullVersion =
    (ua.includes('Chrome/')
      ? ua.match(/Chrome\/([\d.]+)/)?.[1]
      : browserVersion.match(/(\d+(?:\.\d+)*)/)?.[1]) ?? '0.0';
  const mobile = ua.includes('Android');

  return {
    userAgent: ua,
    platform: getPlatform(ua, false),
    userAgentMetadata: {
      brands: getBrands(fullVersion.split('.')[0] ?? '0'),
      fullVersion,
      platform: getPlatform(ua, true),
      platformVersion: getPlatformVersion(ua),
      architecture: mobile ? '' : 'x86',
      model: mobile ? (ua.match(/Android.*?;\s([^)]+)/)?.[1] ?? '') : '',
      mobile,
    },
  };
}
