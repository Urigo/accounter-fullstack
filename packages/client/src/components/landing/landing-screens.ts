import type { LandingLang } from './landing-seo.js';

/**
 * The screenshots on the landing page: screens of the app itself, holding the books of the demo
 * company (`packages/server/src/demo-fixtures/company`), whose every name and figure is invented.
 *
 * `demo-screenshots/capture.ts` takes them and writes the files under `public/screenshots/`; this
 * module is what it and the page agree on: which screens, in what size, under which names. Take
 * them again after a change to one of these screens:
 *
 *   yarn workspace @accounter/client screenshots
 */

export const SCREEN_NAMES = ['charges', 'vat-report', 'payroll', 'business'] as const;
export type ScreenName = (typeof SCREEN_NAMES)[number];

export const SCREEN_THEMES = ['light', 'dark'] as const;
export type ScreenTheme = (typeof SCREEN_THEMES)[number];

/**
 * The window every screen is taken in, in CSS pixels: as narrow as the charges table fits, and as
 * tall as a charge with its transaction, its document and its ledger records takes.
 */
export const SCREEN_VIEWPORT = { width: 1440, height: 1140 } as const;

/**
 * The widths each picture is saved in. The page's column is 1104 CSS pixels at its widest
 * (`max-w-6xl` less its padding), so the first is that column on a plain display and on a phone,
 * and the second is the same column on a display with two device pixels to a CSS pixel.
 */
export const SCREEN_WIDTHS = [1104, 2208] as const;

/** The size the page reserves for a picture before it loads: its narrower file. */
export const SCREEN_SIZE = {
  width: SCREEN_WIDTHS[0],
  height: (SCREEN_WIDTHS[0] * SCREEN_VIEWPORT.height) / SCREEN_VIEWPORT.width,
} as const;

/** How wide a picture is drawn, for the browser to choose a file by. */
export const SCREEN_SIZES_ATTRIBUTE = `(min-width: 72rem) ${SCREEN_SIZE.width}px, calc(100vw - 2rem)`;

/** The file's name under `public/screenshots/`. */
export function screenFileName(
  name: ScreenName,
  lang: LandingLang,
  theme: ScreenTheme,
  width: number,
): string {
  return `${name}-${lang}-${theme}-${width}.webp`;
}

/** The address the page loads a picture from. */
export function screenUrl(
  name: ScreenName,
  lang: LandingLang,
  theme: ScreenTheme,
  width: number,
): string {
  return `/screenshots/${screenFileName(name, lang, theme, width)}`;
}
