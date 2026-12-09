import type { Page } from 'playwright';
import {
  IsracardPlatformOptions,
  scrapeIsracardPlatform,
  type IsracardPlatformCredentials,
  type IsracardPlatformSite,
} from './isracard-platform.js';

const SITE: IsracardPlatformSite = { name: 'Amex', baseUrl: 'https://he.americanexpress.co.il' };

// Amex runs on Isracard's platform: the login flow, endpoints and response handling are shared,
// see isracard-platform.ts.
export async function amex(
  page: Page,
  credentials: AmexCredentials,
  options: AmexOptions = new IsracardPlatformOptions(),
) {
  return scrapeIsracardPlatform(SITE, page, credentials, options);
}

export type AmexOptions = IsracardPlatformOptions;

export type AmexCredentials = IsracardPlatformCredentials;
