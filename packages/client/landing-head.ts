import type { Plugin } from 'vite';
import { CONTENT } from './src/components/landing/landing-content.js';
import {
  LANDING_PATHS,
  LANDING_SEO,
  landingLangOfPath,
  SITE_URL,
  type LandingLang,
} from './src/components/landing/landing-seo.js';

/**
 * What a search engine and a link preview learn about Accounter, written into the HTML itself.
 *
 * The client is a single-page app: every address is answered with the same `index.html`, and the
 * page a visitor sees is drawn by scripts. A link preview never runs them, and a crawler may not,
 * so the title, the description, the address of each language and the structured data have to be
 * in the file as it is served.
 *
 * The landing page has two addresses, Hebrew at `/` and English at `/en`, and each gets a file:
 * `index.html` carries the Hebrew head, and the build writes `en.html` beside it with the English
 * one. Cloudflare Pages serves `en.html` at `/en`, and `index.html` at every address that has no
 * file of its own, which is every screen of the app. Those are not pages for a search engine, so a
 * script in the head takes the landing page's claims back there: see {@link APP_PATH_SCRIPT}.
 *
 * Only the production site is offered to search engines. Any other build (staging, a preview)
 * says `noindex` and its `robots.txt` turns crawlers away.
 */

const LANGS: readonly LandingLang[] = ['he', 'en'];

/** Where a visitor whose language is neither is sent by a search engine. */
const DEFAULT_LANG: LandingLang = 'en';

const REPOSITORY_URL = 'https://github.com/Urigo/accounter-fullstack';

/** The comment in `index.html` that the head replaces. */
export const LANDING_HEAD_SLOT = '<!-- landing-head -->';

function pageUrl(lang: LandingLang): string {
  return SITE_URL + LANDING_PATHS[lang];
}

function attribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

/**
 * The structured data of one language's page (schema.org, as JSON-LD): the product, the site, and
 * the questions the page answers. The questions come from `LANDING_SEO`, which the page renders
 * too, so what a search engine is told is what a visitor reads.
 */
export function landingStructuredData(lang: LandingLang): Record<string, unknown> {
  const seo = LANDING_SEO[lang];
  const url = pageUrl(lang);
  const imageUrl = SITE_URL + seo.image;
  const publisher = { '@type': 'Organization', name: 'The Guild', url: 'https://the-guild.dev' };
  const organization = {
    '@type': 'Organization',
    '@id': `${SITE_URL}/#organization`,
    name: 'Accounter',
    url: SITE_URL,
    logo: {
      '@type': 'ImageObject',
      url: `${SITE_URL}/icons/accounter-icon-512.png`,
      width: 512,
      height: 512,
    },
    sameAs: [REPOSITORY_URL],
    maintainer: publisher,
  };
  const website = {
    '@type': 'WebSite',
    '@id': `${SITE_URL}/#website`,
    url: `${SITE_URL}/`,
    name: 'Accounter',
    description: seo.description,
    inLanguage: LANGS,
    publisher: { '@id': `${SITE_URL}/#organization` },
  };
  const webPage = {
    '@type': 'WebPage',
    '@id': `${url}#webpage`,
    url,
    name: seo.title,
    description: seo.description,
    inLanguage: lang,
    isPartOf: { '@id': `${SITE_URL}/#website` },
    about: { '@id': `${SITE_URL}/#software` },
    publisher: { '@id': `${SITE_URL}/#organization` },
    primaryImageOfPage: {
      '@type': 'ImageObject',
      url: imageUrl,
      width: 1200,
      height: 630,
      caption: seo.imageAlt,
    },
  };
  const software = {
    '@type': 'SoftwareApplication',
    '@id': `${SITE_URL}/#software`,
    name: 'Accounter',
    url,
    description: seo.description,
    inLanguage: lang,
    applicationCategory: 'BusinessApplication',
    applicationSubCategory: 'Accounting software',
    operatingSystem: 'Web',
    image: imageUrl,
    license: 'https://opensource.org/license/mit',
    sameAs: [REPOSITORY_URL],
    featureList: CONTENT[lang].features.items.map(item => item.title),
    author: publisher,
    maintainer: publisher,
    publisher: { '@id': `${SITE_URL}/#organization` },
  };
  const faq = {
    '@type': 'FAQPage',
    '@id': `${url}#faq`,
    url: `${url}#faq`,
    inLanguage: lang,
    mainEntity: seo.faq.map(entry => ({
      '@type': 'Question',
      name: entry.question,
      acceptedAnswer: { '@type': 'Answer', text: entry.answer },
    })),
  };
  return {
    '@context': 'https://schema.org',
    '@graph': [organization, website, webPage, software, faq],
  };
}

/**
 * Runs before anything else on a page that is not the landing page, which was served the landing
 * page's head all the same. It takes back what is true of the landing page only (`data-landing`:
 * the canonical address, the other language, the structured data), sets the app's own title,
 * language and direction until the app does, and asks not to be indexed: the screens behind it
 * need a login. The preview tags (`og:*`) stay, so a shared link to the app still shows Accounter.
 */
const APP_PATH_SCRIPT = `(() => {
  const path = location.pathname.replace(/\\/+$/, '') || '/';
  if (${JSON.stringify(Object.values(LANDING_PATHS))}.includes(path)) {
    return;
  }
  for (const tag of document.querySelectorAll('[data-landing]')) {
    tag.remove();
  }
  document.title = 'Accounter';
  document.documentElement.lang = 'en';
  document.documentElement.dir = 'ltr';
  if (!document.querySelector('meta[name="robots"]')) {
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex';
    document.head.append(robots);
  }
})();`;

/** The head tags of one language's landing page. `indexable` is false outside production. */
export function landingHead(lang: LandingLang, indexable: boolean): string {
  const seo = LANDING_SEO[lang];
  const url = pageUrl(lang);
  const otherLocales = LANGS.filter(other => other !== lang).map(
    other => `<meta property="og:locale:alternate" content="${LANDING_SEO[other].locale}" />`,
  );
  // `<` cannot end the script early inside JSON when it is written as an escape.
  const structuredData = JSON.stringify(landingStructuredData(lang)).replaceAll('<', '\\u003c');
  const tags = [
    `<title>${attribute(seo.title)}</title>`,
    `<meta name="description" content="${attribute(seo.description)}" />`,
    ...(indexable
      ? [
          '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" data-landing />',
        ]
      : ['<meta name="robots" content="noindex, nofollow" />']),
    '<meta name="color-scheme" content="light dark" />',
    '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f4f7fc" />',
    '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0b0e13" />',
    `<link rel="canonical" href="${url}" data-landing />`,
    ...LANGS.map(
      other => `<link rel="alternate" hreflang="${other}" href="${pageUrl(other)}" data-landing />`,
    ),
    `<link rel="alternate" hreflang="x-default" href="${pageUrl(DEFAULT_LANG)}" data-landing />`,
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="Accounter" />',
    `<meta property="og:url" content="${url}" data-landing />`,
    `<meta property="og:title" content="${attribute(seo.title)}" />`,
    `<meta property="og:description" content="${attribute(seo.description)}" />`,
    `<meta property="og:locale" content="${seo.locale}" />`,
    ...otherLocales,
    `<meta property="og:image" content="${SITE_URL}${seo.image}" />`,
    '<meta property="og:image:type" content="image/png" />',
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    `<meta property="og:image:alt" content="${attribute(seo.imageAlt)}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${attribute(seo.title)}" />`,
    `<meta name="twitter:description" content="${attribute(seo.description)}" />`,
    `<meta name="twitter:image" content="${SITE_URL}${seo.image}" />`,
    `<meta name="twitter:image:alt" content="${attribute(seo.imageAlt)}" />`,
    `<script type="application/ld+json" data-landing>${structuredData}</script>`,
    `<script>${APP_PATH_SCRIPT}</script>`,
  ];
  return tags.join('\n    ');
}

function htmlTag(lang: LandingLang): string {
  return `<html lang="${lang}" dir="${LANDING_SEO[lang].dir}">`;
}

/** `index.html` with the head of one language's page in its slot, and `<html>` in that language. */
export function withLandingHead(html: string, lang: LandingLang, indexable: boolean): string {
  if (!html.includes(LANDING_HEAD_SLOT)) {
    throw new Error(`index.html has no ${LANDING_HEAD_SLOT} for the landing page's head`);
  }
  const opening = /<html\b[^>]*>/;
  if (!opening.test(html)) {
    throw new Error('index.html has no <html> tag to set the language on');
  }
  return html
    .replace(opening, () => htmlTag(lang))
    .replace(LANDING_HEAD_SLOT, () => landingHead(lang, indexable));
}

/**
 * The built page of one language, made from the built page of another: the same scripts and
 * styles, with the head and the `<html>` tag exchanged. It fails when either is not found as
 * written, which would otherwise ship the wrong language's head without a word.
 */
export function inLanguage(
  html: string,
  from: LandingLang,
  to: LandingLang,
  indexable: boolean,
): string {
  const head = landingHead(from, indexable);
  if (!html.includes(head) || !html.includes(htmlTag(from))) {
    throw new Error(`The built index.html does not carry the ${from} landing head as written`);
  }
  return html
    .replace(htmlTag(from), () => htmlTag(to))
    .replace(head, () => landingHead(to, indexable));
}

/** Crawlers are welcome on the production site and turned away everywhere else. */
export function robotsTxt(indexable: boolean): string {
  return indexable
    ? `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`
    : 'User-agent: *\nDisallow: /\n';
}

/** The two landing pages, each naming the other as its translation. */
export function sitemapXml(): string {
  const alternates = [
    ...LANGS.map(lang => ({ hreflang: lang as string, href: pageUrl(lang) })),
    { hreflang: 'x-default', href: pageUrl(DEFAULT_LANG) },
  ]
    .map(
      ({ hreflang, href }) =>
        `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${href}" />`,
    )
    .join('\n');
  const urls = LANGS.map(
    lang => `  <url>\n    <loc>${pageUrl(lang)}</loc>\n${alternates}\n  </url>`,
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
}

/** The file a language's page is built as. Pages serves `en.html` at `/en`, with no redirect. */
function fileOf(lang: LandingLang): string | null {
  const path = LANDING_PATHS[lang];
  return path === '/' ? null : `${path.slice(1)}.html`;
}

type BundleAsset = { type: string; source?: string | Uint8Array };

/**
 * Fills the head of `index.html` (see the top of this file), and in a build also writes the page of
 * every other language, `robots.txt` and `sitemap.xml`.
 *
 * `enforce: 'post'`: the other pages are made from the finished `index.html`, which Vite adds to
 * the bundle after the hooks of ordinary plugins have run.
 */
export function landingHeadPlugin(): Plugin {
  let indexable = false;
  // The language of the file at `/`: the one whose path is the root.
  const rootLang = LANGS.find(lang => fileOf(lang) === null) ?? 'he';
  return {
    name: 'accounter:landing-head',
    enforce: 'post',
    configResolved(config) {
      indexable = config.command === 'build' && config.mode === 'production';
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, context) {
        // The dev server answers every address from this one file, so it can give `/en` its own
        // head, as the built `en.html` does. A build makes the root's page here.
        const requested = context.originalUrl
          ? landingLangOfPath(new URL(context.originalUrl, 'http://localhost').pathname)
          : null;
        return withLandingHead(html, requested ?? rootLang, indexable);
      },
    },
    generateBundle(_options, bundle) {
      const index = (bundle as Record<string, BundleAsset>)['index.html'];
      const html =
        typeof index?.source === 'string'
          ? index.source
          : index?.source && new TextDecoder().decode(index.source);
      if (!html) {
        throw new Error('index.html is not in the bundle yet: the other landing pages need it');
      }
      for (const lang of LANGS) {
        const fileName = fileOf(lang);
        if (fileName) {
          this.emitFile({
            type: 'asset',
            fileName,
            source: inLanguage(html, rootLang, lang, indexable),
          });
        }
      }
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt(indexable) });
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml() });
    },
  };
}
