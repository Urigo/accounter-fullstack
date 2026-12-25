import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { CONTENT, type LandingContent } from './src/components/landing/landing-content.js';
import { screenFileName } from './src/components/landing/landing-screens.js';
import { LANDING_SEO, SITE_URL, type LandingLang } from './src/components/landing/landing-seo.js';

/**
 * Draws the picture a link to the landing page is shown with (Open Graph, 1200 by 630), one per
 * language, into `public/og-he.png` and `public/og-en.png`. `landing-head.ts` names them in the
 * page's head.
 *
 * The picture is the top of the landing page: the headline on white, beside the real charges
 * screenshot. The words come from the page's own content, so run this again after changing the
 * headline or the proof line, and commit the two files:
 *
 *   yarn workspace @accounter/client og:images
 *
 * It needs Playwright's Chromium, which the end-to-end tests install (`yarn playwright install
 * chromium`). `OG_BROWSER=/path/to/a/chromium` draws with another Chromium instead.
 */

const here = import.meta.dirname;
const require = createRequire(import.meta.url);

function fontFace(family: string, file: string, weight: string): string {
  const data = readFileSync(file).toString('base64');
  return `@font-face { font-family: '${family}'; font-weight: ${weight}; src: url(data:font/woff2;base64,${data}) format('woff2'); }`;
}

const honeycomb = (file: string): string => path.join(here, 'src/styles/honeycomb/fonts', file);

const FONTS = [
  fontFace('Instrument Sans', honeycomb('instrument-sans-latin-wght-normal.woff2'), '400 700'),
  fontFace('JetBrains Mono', honeycomb('jetbrains-mono-latin-wght-normal.woff2'), '400 700'),
  fontFace(
    'Noto Sans Hebrew',
    require.resolve('@fontsource-variable/noto-sans-hebrew/files/noto-sans-hebrew-hebrew-wght-normal.woff2'),
    '100 900',
  ),
].join('\n');

const LOGO = readFileSync(path.join(here, 'public/icons/accounter-logo.svg'), 'utf8');

const STYLES = `
  * { box-sizing: border-box; margin: 0; }
  body {
    width: 1200px; height: 630px; overflow: hidden;
    background: #ffffff; color: #0a0d12;
    font-family: 'Instrument Sans', 'Noto Sans Hebrew', sans-serif;
  }
  .page {
    height: 100%; padding: 52px 64px;
    display: grid; grid-template-columns: 1fr 548px; column-gap: 56px; align-items: center;
  }
  .brand { display: flex; align-items: center; gap: 10px; font: 600 22px 'Instrument Sans', 'Noto Sans Hebrew', sans-serif; letter-spacing: -0.02em; }
  .brand svg { width: 34px; height: 34px; }
  h1 {
    margin-top: 42px; font: 680 68px/0.97 'Instrument Sans', sans-serif;
    letter-spacing: -0.04em; text-wrap: balance;
  }
  [dir='rtl'] h1 {
    font-family: 'Noto Sans Hebrew', 'Instrument Sans', sans-serif;
    font-weight: 700; letter-spacing: 0; font-size: 58px; line-height: 1.08;
  }
  .proof {
    margin-top: 28px; max-width: 26rem;
    font-size: 16px; line-height: 1.5; color: #4b5563;
  }
  .site {
    margin-top: 30px; direction: ltr;
    font: 500 15px 'JetBrains Mono', monospace; letter-spacing: 0.02em; color: #3562bd;
  }
  .shot {
    background: #ffffff; border: 1px solid #e4e7ec; border-radius: 20px; padding: 6px;
    box-shadow: 0 1px 2px rgb(10 13 18 / 0.04), 0 24px 48px rgb(10 13 18 / 0.12);
  }
  .shot img { display: block; width: 100%; height: auto; border-radius: 14px; }
`;

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function screenshotData(lang: LandingLang): string {
  const file = path.join(
    here,
    'public/screenshots',
    screenFileName('charges', lang, 'light', 1104),
  );
  return `data:image/webp;base64,${readFileSync(file).toString('base64')}`;
}

function pageOf(lang: LandingLang): string {
  const content: LandingContent = CONTENT[lang];
  const [firstLine, secondLine] = content.hero.titleLines;
  return `<!doctype html>
<html lang="${lang}" dir="${LANDING_SEO[lang].dir}">
  <head><meta charset="UTF-8" /><style>${FONTS}${STYLES}</style></head>
  <body>
    <div class="page">
      <div>
        <div class="brand">${LOGO}<span dir="ltr">Accounter</span></div>
        <h1><span>${escapeHtml(firstLine)}</span><br /><span>${escapeHtml(secondLine)}</span></h1>
        <p class="proof">${escapeHtml(content.hero.proof)}</p>
        <div class="site">${new URL(SITE_URL).host.replace(/^www\./, '')}</div>
      </div>
      <div class="shot"><img src="${screenshotData(lang)}" alt="" /></div>
    </div>
  </body>
</html>`;
}

const browser = await chromium.launch({ executablePath: process.env.OG_BROWSER || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  for (const lang of ['he', 'en'] as const) {
    await page.setContent(pageOf(lang));
    await page.evaluate(() => document.fonts.ready);
    const file = path.join(here, 'public', path.basename(LANDING_SEO[lang].image));
    await page.screenshot({ path: file, type: 'png' });
    process.stdout.write(`Wrote ${path.relative(here, file)}\n`);
  }
} finally {
  await browser.close();
}
