import type { Plugin } from 'vite';
import { isAppPath, redirectsFile } from './app-paths.js';
import { renderLanding } from './prerender-landing.js';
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
 * The client is a single-page app: the page a visitor sees is drawn by scripts. A link preview never
 * runs them, and a crawler may not, so the title, the description, the address of each language, the
 * structured data and the page's own text have to be in the file as it is served.
 *
 * A build writes four pages, all loading the same app:
 *
 * - `index.html`, the landing page in Hebrew, at `/`.
 * - `en.html`, the landing page in English, at `/en`.
 * - `app.html`, an empty page that asks not to be indexed, at every address of the app
 *   (`_redirects`, from `app-paths.ts`).
 * - `404.html`, the same empty page. Cloudflare Pages answers any other address with it, and with
 *   the status 404. It still loads the app, so a screen missing from the list would work.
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
  const publisher = { '@type': 'Organization', name: 'The Guild', url: 'https://the-guild.dev' };
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        url: `${SITE_URL}/`,
        name: 'Accounter',
        inLanguage: LANGS,
        publisher,
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${SITE_URL}/#software`,
        name: 'Accounter',
        url,
        description: seo.description,
        inLanguage: lang,
        applicationCategory: 'BusinessApplication',
        applicationSubCategory: 'Accounting software',
        operatingSystem: 'Web',
        image: SITE_URL + seo.image,
        license: 'https://opensource.org/license/mit',
        sameAs: [REPOSITORY_URL],
        publisher,
      },
      {
        '@type': 'FAQPage',
        '@id': `${url}#faq`,
        inLanguage: lang,
        mainEntity: seo.faq.map(entry => ({
          '@type': 'Question',
          name: entry.question,
          acceptedAnswer: { '@type': 'Answer', text: entry.answer },
        })),
      },
    ],
  };
}

/**
 * Someone with a session is sent on from the landing page into the app, so the page written into the
 * HTML stays hidden for them: it would only flash. A session is noted where Accounter's own sign-in
 * keeps its note (`lib/cookie-session.ts`; `"ended"` is one the server refused), or where the Auth0
 * SDK keeps its own (`lib/auth0-session.ts`).
 */
const SESSION_SCRIPT = `try {
      const note = localStorage.getItem('accounter:session') ?? 'null';
      if (
        !['null', '"ended"'].includes(note) ||
        Object.keys(localStorage).some(key => key.startsWith('@@auth0spajs@@'))
      ) {
        document.documentElement.dataset.session = '';
      }
    } catch {
      // Storage is blocked, so there is no session either.
    }`;

/** The tags of a link preview, which the app's pages carry too: a shared link shows Accounter. */
function previewTags(lang: LandingLang): string[] {
  const seo = LANDING_SEO[lang];
  return [
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="Accounter" />',
    `<meta property="og:title" content="${attribute(seo.title)}" />`,
    `<meta property="og:description" content="${attribute(seo.description)}" />`,
    `<meta property="og:locale" content="${seo.locale}" />`,
    ...LANGS.filter(other => other !== lang).map(
      other => `<meta property="og:locale:alternate" content="${LANDING_SEO[other].locale}" />`,
    ),
    `<meta property="og:image" content="${SITE_URL}${seo.image}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    `<meta property="og:image:alt" content="${attribute(seo.imageAlt)}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
  ];
}

/** The head tags of the app's own pages, which need a login and are not for a search engine. */
export function appHead(): string {
  return [
    '<title>Accounter</title>',
    '<meta name="robots" content="noindex" />',
    ...previewTags('he'),
  ].join('\n    ');
}

/** The head tags of one language's landing page. `indexable` is false outside production. */
export function landingHead(lang: LandingLang, indexable: boolean): string {
  const seo = LANDING_SEO[lang];
  const url = pageUrl(lang);
  // `<` cannot end the script early inside JSON when it is written as an escape.
  const structuredData = JSON.stringify(landingStructuredData(lang)).replaceAll('<', '\\u003c');
  const tags = [
    `<title>${attribute(seo.title)}</title>`,
    `<meta name="description" content="${attribute(seo.description)}" />`,
    ...(indexable ? [] : ['<meta name="robots" content="noindex, nofollow" />']),
    `<link rel="canonical" href="${url}" />`,
    ...LANGS.map(other => `<link rel="alternate" hreflang="${other}" href="${pageUrl(other)}" />`),
    `<link rel="alternate" hreflang="x-default" href="${pageUrl(DEFAULT_LANG)}" />`,
    `<meta property="og:url" content="${url}" />`,
    ...previewTags(lang),
    `<script type="application/ld+json">${structuredData}</script>`,
    `<script>${SESSION_SCRIPT}</script>`,
  ];
  return tags.join('\n    ');
}

function htmlTag(lang: LandingLang): string {
  return `<html lang="${lang}" dir="${LANDING_SEO[lang].dir}">`;
}

/** `<html>` on the app's pages, until the app sets its own language. */
const APP_HTML_TAG = '<html lang="en" dir="ltr">';

function withHead(html: string, htmlOpening: string, head: string): string {
  if (!html.includes(LANDING_HEAD_SLOT)) {
    throw new Error(`index.html has no ${LANDING_HEAD_SLOT} for the page's head`);
  }
  const opening = /<html\b[^>]*>/;
  if (!opening.test(html)) {
    throw new Error('index.html has no <html> tag to set the language on');
  }
  return html.replace(opening, () => htmlOpening).replace(LANDING_HEAD_SLOT, () => head);
}

/** `index.html` with the head of one language's page in its slot, and `<html>` in that language. */
export function withLandingHead(html: string, lang: LandingLang, indexable: boolean): string {
  return withHead(html, htmlTag(lang), landingHead(lang, indexable));
}

/** `index.html` as a page of the app. */
export function withAppHead(html: string): string {
  return withHead(html, APP_HTML_TAG, appHead());
}

/** Exchanges the head and the `<html>` tag of a built landing page. */
function exchangeHead(
  html: string,
  from: LandingLang,
  htmlOpening: string,
  head: string,
  indexable: boolean,
): string {
  const current = landingHead(from, indexable);
  if (!html.includes(current) || !html.includes(htmlTag(from))) {
    throw new Error(`The built index.html does not carry the ${from} landing head as written`);
  }
  return html.replace(htmlTag(from), () => htmlOpening).replace(current, () => head);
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
  return exchangeHead(html, from, htmlTag(to), landingHead(to, indexable), indexable);
}

/** The app's page, made from a built landing page. */
export function asAppPage(html: string, from: LandingLang, indexable: boolean): string {
  return exchangeHead(html, from, APP_HTML_TAG, appHead(), indexable);
}

const EMPTY_ROOT = '<div id="root"></div>';

// Beside the page and not in the head, where Vite would rewrite it: see `exchangeHead`.
const HIDE_WITH_A_SESSION = '<style>[data-session] [data-prerendered]{display:none}</style>';

/** A page with the landing page's HTML where the app will draw it. */
export function withLandingBody(html: string, body: string): string {
  if (!html.includes(EMPTY_ROOT)) {
    throw new Error(`index.html has no ${EMPTY_ROOT} for the landing page's text`);
  }
  return html.replace(
    EMPTY_ROOT,
    () => `<div id="root">${HIDE_WITH_A_SESSION}<div data-prerendered>${body}</div></div>`,
  );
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
 * Writes the pages described at the top of this file, with `robots.txt`, `sitemap.xml` and
 * `_redirects`. The dev server only gets the head of the address that was asked for.
 *
 * `enforce: 'post'`: the pages are made from the finished `index.html`, which Vite adds to the bundle
 * after the hooks of ordinary plugins have run.
 */
export function landingHeadPlugin(
  render: () => Promise<Record<LandingLang, string>> = renderLanding,
): Plugin {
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
        // The dev server answers every address from this one file. A build makes the root's page
        // here, and the others from it below.
        if (!context.originalUrl) {
          return withLandingHead(html, rootLang, indexable);
        }
        const lang = landingLangOfPath(new URL(context.originalUrl, 'http://localhost').pathname);
        return lang ? withLandingHead(html, lang, indexable) : withAppHead(html);
      },
    },
    configurePreviewServer(server) {
      // What `_redirects` does on the host.
      server.middlewares.use((request, _response, next) => {
        const { pathname, search } = new URL(request.url ?? '/', 'http://localhost');
        if (isAppPath(pathname)) {
          request.url = `/app.html${search}`;
        }
        next();
      });
    },
    async generateBundle(_options, bundle) {
      const index = (bundle as Record<string, BundleAsset>)['index.html'];
      const html =
        typeof index?.source === 'string'
          ? index.source
          : index?.source && new TextDecoder().decode(index.source);
      if (!index || !html) {
        throw new Error('index.html is not in the bundle yet: the other pages need it');
      }
      const bodies = await render();
      for (const lang of LANGS) {
        const fileName = fileOf(lang);
        if (fileName) {
          const page = inLanguage(html, rootLang, lang, indexable);
          this.emitFile({ type: 'asset', fileName, source: withLandingBody(page, bodies[lang]) });
        }
      }
      const appPage = asAppPage(html, rootLang, indexable);
      this.emitFile({ type: 'asset', fileName: 'app.html', source: appPage });
      this.emitFile({ type: 'asset', fileName: '404.html', source: appPage });
      this.emitFile({ type: 'asset', fileName: '_redirects', source: redirectsFile() });
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt(indexable) });
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml() });
      index.source = withLandingBody(html, bodies[rootLang]);
    },
  };
}
