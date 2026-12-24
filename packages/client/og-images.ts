import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { CONTENT, type LandingContent } from './src/components/landing/landing-content.js';
import { LANDING_SEO, SITE_URL, type LandingLang } from './src/components/landing/landing-seo.js';

/**
 * Draws the picture a link to the landing page is shown with (Open Graph, 1200 by 630), one per
 * language, into `public/og-he.png` and `public/og-en.png`. `landing-head.ts` names them in the
 * page's head.
 *
 * The picture is the top of the landing page: its headline and its example charge, in the page's
 * fonts and light colours. The words come from the page's own content, so run this again after
 * changing the headline or the example, and commit the two files:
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
  fontFace('Redaction', honeycomb('redaction-latin-400-normal.woff2'), '400'),
  fontFace('Instrument Sans', honeycomb('instrument-sans-latin-wght-normal.woff2'), '400 700'),
  fontFace('JetBrains Mono', honeycomb('jetbrains-mono-latin-wght-normal.woff2'), '400 700'),
  fontFace(
    'Frank Ruhl Libre',
    require.resolve('@fontsource-variable/frank-ruhl-libre/files/frank-ruhl-libre-hebrew-wght-normal.woff2'),
    '300 900',
  ),
  fontFace(
    'Noto Sans Hebrew',
    require.resolve('@fontsource-variable/noto-sans-hebrew/files/noto-sans-hebrew-hebrew-wght-normal.woff2'),
    '100 900',
  ),
].join('\n');

const LOGO = readFileSync(path.join(here, 'public/icons/accounter-logo.svg'), 'utf8');

/** The light theme's colours, as the page resolves them (`src/styles/honeycomb/tokens.css`). */
const STYLES = `
  * { box-sizing: border-box; margin: 0; }
  body {
    width: 1200px; height: 630px; overflow: hidden;
    background: #f4f2ec; color: #1f1e1b;
    font-family: 'Instrument Sans', 'Noto Sans Hebrew', sans-serif;
  }
  .ruled {
    position: absolute; inset: 0;
    background-image: linear-gradient(to bottom, #e2e0d7 1px, transparent 1px);
    background-size: 100% 42px;
  }
  .page {
    position: relative; height: 100%; padding: 56px 64px;
    display: grid; grid-template-columns: 1fr 492px; column-gap: 48px; align-items: center;
  }
  .brand { display: flex; align-items: center; gap: 14px; font: 400 34px 'Redaction', serif; }
  .brand svg { width: 44px; height: 44px; }
  h1 {
    margin-top: 44px; font: 400 66px/1.12 'Redaction', 'Frank Ruhl Libre', serif;
    text-wrap: balance;
  }
  [dir='rtl'] h1 { font-weight: 500; font-size: 62px; line-height: 1.2; }
  .site {
    display: inline-block; margin-top: 44px; padding-bottom: 6px;
    border-bottom: 4px solid #c3e100; direction: ltr;
    font: 500 24px 'JetBrains Mono', monospace; color: #57554e;
  }
  .card { background: #fff; border-radius: 16px; box-shadow: 0 1px 2px rgb(0 0 0 / 0.06), 0 12px 32px rgb(0 0 0 / 0.08); }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding: 22px 26px; border-bottom: 1px solid #e2e0d7; }
  .head b { display: block; font-weight: 600; font-size: 21px; }
  .head span { display: block; margin-top: 4px; font-size: 17px; color: #6e6c65; }
  .tag { flex: none; padding: 4px 12px; border-radius: 6px; background: #ccf0d5; color: #007b22; font-size: 16px; font-weight: 500; }
  .part { display: flex; gap: 14px; padding: 18px 26px; border-bottom: 1px solid #eae8e0; font-size: 17px; }
  .part:last-child { border-bottom: 0; }
  .label { flex: none; width: 76px; padding-top: 3px; font: 500 13px 'JetBrains Mono', 'Noto Sans Hebrew', monospace; letter-spacing: 0.08em; text-transform: uppercase; color: #6e6c65; }
  .lines { flex: 1; display: flex; flex-direction: column; gap: 8px; }
  .line { display: flex; justify-content: space-between; gap: 16px; }
  .side { display: inline-block; width: 56px; color: #6e6c65; }
  .amount { flex: none; direction: ltr; font: 400 16px 'JetBrains Mono', monospace; }
  .tag i { margin-inline-end: 6px; font-style: normal; }
`;

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function line(text: string, amount: string, side?: string): string {
  const label = side ? `<span class="side">${escapeHtml(side)}</span>` : '';
  return `<div class="line"><span>${label}${escapeHtml(text)}</span><span class="amount">${escapeHtml(amount)}</span></div>`;
}

function part(label: string, lines: string[]): string {
  return `<div class="part"><div class="label">${escapeHtml(label)}</div><div class="lines">${lines.join('')}</div></div>`;
}

function card({ example }: LandingContent): string {
  return `<div class="card">
    <div class="head">
      <div><b>${escapeHtml(example.counterparty)}</b><span>${escapeHtml(example.date)}</span></div>
      <div class="tag"><i>✓</i>${escapeHtml(example.status)}</div>
    </div>
    ${part(example.transaction.label, [line(example.transaction.source, example.transaction.amount)])}
    ${part(example.document.label, [line(example.document.source, example.document.amount)])}
    ${part(
      example.ledger.label,
      example.ledger.rows.map(row => line(row.account, row.amount, example.ledger[row.side])),
    )}
  </div>`;
}

function pageOf(lang: LandingLang): string {
  const content = CONTENT[lang];
  return `<!doctype html>
<html lang="${lang}" dir="${LANDING_SEO[lang].dir}">
  <head><meta charset="UTF-8" /><style>${FONTS}${STYLES}</style></head>
  <body>
    <div class="ruled"></div>
    <div class="page">
      <div>
        <div class="brand">${LOGO}<span dir="ltr">Accounter</span></div>
        <h1>${escapeHtml(content.hero.title)}</h1>
        <div class="site">${new URL(SITE_URL).host.replace(/^www\./, '')}</div>
      </div>
      ${card(content)}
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
