import type { Page } from 'playwright';
import {
  IsracardPlatformOptions,
  scrapeIsracardPlatform,
  type IsracardPlatformCredentials,
  type IsracardPlatformSite,
} from './isracard-platform.js';

const SITE: IsracardPlatformSite = { name: 'Isracard', baseUrl: 'https://digital.isracard.co.il' };

// The login flow, endpoints and response handling are shared with Amex: see isracard-platform.ts.
export async function isracard(
  page: Page,
  credentials: IsracardCredentials,
  options: IsracardOptions = new IsracardPlatformOptions(),
) {
  return scrapeIsracardPlatform(SITE, page, credentials, options);
}

export type IsracardOptions = IsracardPlatformOptions;

export type IsracardCredentials = IsracardPlatformCredentials;
