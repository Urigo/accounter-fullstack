import type { Plugin } from 'vite';
import { isAppPath, redirectsFile } from './app-paths.js';
import { renderLanding } from './prerender-landing.js';
import {
  LANDING_SEO,
  PUBLIC_PAGES,
  publicPageOfPath,
  publicPath,
  SITE_URL,
  TOPIC_SEO,
  type FaqEntry,
  type LandingLang,
  type PublicPage,
  type TopicId,
} from './src/components/landing/landing-seo.js';
import { TOPIC_CONTENT } from './src/components/landing/topic-content.js';

/**
 * What a search engine and a link preview learn about Accounter, written into the HTML itself.
 *
 * The client is a single-page app: the page a visitor sees is drawn by scripts. A link preview never
 * runs them, and a crawler may not, so the title, the description, the address of each language, the
 * structured data and the page's own text have to be in the file as it is served.
 *
 * A build writes these pages, all loading the same app:
 *
 * - `index.html`, the landing page in Hebrew, at `/`.
 * - `en.html`, the landing page in English, at `/en`.
 * - A page per tax filing in each language, `pcn874.html` at `/pcn874` and `en/pcn874.html` at
 *   `/en/pcn874` (`PUBLIC_PAGES` has them all).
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

/** The page at `/`, which Vite builds as `index.html` and the others are made from. */
const ROOT_PAGE: PublicPage = { lang: 'he', topic: null };

function pageUrl(page: PublicPage): string {
  return SITE_URL + publicPath(page);
}

/** What the page is called and how it is described, in a search result and in a link preview. */
function seoOf({ lang, topic }: PublicPage): { title: string; description: string } {
  return topic ? TOPIC_SEO[lang][topic] : LANDING_SEO[lang];
}

function attribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function publisher(): Record<string, unknown> {
  return { '@type': 'Organization', name: 'The Guild', url: 'https://the-guild.dev' };
}

function websiteData(): Record<string, unknown> {
  return {
    '@type': 'WebSite',
    '@id': `${SITE_URL}/#website`,
    url: `${SITE_URL}/`,
    name: 'Accounter',
    inLanguage: LANGS,
    publisher: publisher(),
  };
}

function questionsData(page: PublicPage, faq: FaqEntry[]): Record<string, unknown> {
  return {
    '@type': 'FAQPage',
    '@id': `${pageUrl(page)}#faq`,
    inLanguage: page.lang,
    mainEntity: faq.map(entry => ({
      '@type': 'Question',
      name: entry.question,
      acceptedAnswer: { '@type': 'Answer', text: entry.answer },
    })),
  };
}

/**
 * The structured data of a page (schema.org, as JSON-LD): the site, the product or the topic, and
 * the questions the page answers. The questions are the ones the page renders, so what a search
 * engine is told is what a visitor reads.
 */
export function structuredData(page: PublicPage): Record<string, unknown> {
  const { lang, topic } = page;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      websiteData(),
      ...(topic
        ? topicData(page, topic)
        : [softwareData(page), questionsData(page, LANDING_SEO[lang].faq)]),
    ],
  };
}

function softwareData(page: PublicPage): Record<string, unknown> {
  const seo = LANDING_SEO[page.lang];
  return {
    '@type': 'SoftwareApplication',
    '@id': `${SITE_URL}/#software`,
    name: 'Accounter',
    url: pageUrl(page),
    description: seo.description,
    inLanguage: page.lang,
    applicationCategory: 'BusinessApplication',
    applicationSubCategory: 'Accounting software',
    operatingSystem: 'Web',
    image: SITE_URL + seo.image,
    license: 'https://opensource.org/license/mit',
    sameAs: [REPOSITORY_URL],
    publisher: publisher(),
  };
}

function topicData(page: PublicPage, topic: TopicId): Record<string, unknown>[] {
  const { lang } = page;
  const url = pageUrl(page);
  const seo = TOPIC_SEO[lang][topic];
  const content = TOPIC_CONTENT[lang][topic];
  return [
    {
      '@type': 'WebPage',
      '@id': url,
      url,
      name: content.heading,
      description: seo.description,
      inLanguage: lang,
      isPartOf: { '@id': `${SITE_URL}/#website` },
      citation: content.sources.map(source => source.url),
      publisher: publisher(),
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Accounter',
          item: pageUrl({ lang, topic: null }),
        },
        { '@type': 'ListItem', position: 2, name: seo.label, item: url },
      ],
    },
    questionsData(page, content.faq),
  ];
}

/**
 * Someone with a session is sent on from the landing page into the app, so the page written into the
 * HTML stays hidden for them: it would only flash. `lib/cookie-session.ts` keeps the note that this
 * reads; `"ended"` is a session that the server refused.
 */
const SESSION_SCRIPT = `try {
      const note = localStorage.getItem('accounter:session') ?? 'null';
      if (!['null', '"ended"'].includes(note)) {
        document.documentElement.dataset.session = '';
      }
    } catch {
      // Storage is blocked, so there is no session either.
    }`;

/** The tags of a link preview, which the app's pages carry too: a shared link shows Accounter. */
function previewTags(page: PublicPage): string[] {
  const { lang } = page;
  const { title, description } = seoOf(page);
  const seo = LANDING_SEO[lang];
  return [
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="Accounter" />',
    `<meta property="og:title" content="${attribute(title)}" />`,
    `<meta property="og:description" content="${attribute(description)}" />`,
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
    ...previewTags(ROOT_PAGE),
  ].join('\n    ');
}

/** The tags that name a page's two languages as each other's translation. */
function alternates(topic: TopicId | null): { hreflang: string; href: string }[] {
  return [
    ...LANGS.map(lang => ({ hreflang: lang as string, href: pageUrl({ lang, topic }) })),
    { hreflang: 'x-default', href: pageUrl({ lang: DEFAULT_LANG, topic }) },
  ];
}

/** The head tags of a public page. `indexable` is false outside production. */
export function publicHead(page: PublicPage, indexable: boolean): string {
  const seo = seoOf(page);
  const url = pageUrl(page);
  // `<` cannot end the script early inside JSON when it is written as an escape.
  const data = JSON.stringify(structuredData(page)).replaceAll('<', '\\u003c');
  const tags = [
    `<title>${attribute(seo.title)}</title>`,
    `<meta name="description" content="${attribute(seo.description)}" />`,
    ...(indexable ? [] : ['<meta name="robots" content="noindex, nofollow" />']),
    `<link rel="canonical" href="${url}" />`,
    ...alternates(page.topic).map(
      ({ hreflang, href }) => `<link rel="alternate" hreflang="${hreflang}" href="${href}" />`,
    ),
    `<meta property="og:url" content="${url}" />`,
    ...previewTags(page),
    `<script type="application/ld+json">${data}</script>`,
    // A topic page is for everyone, so nothing hides it.
    ...(page.topic ? [] : [`<script>${SESSION_SCRIPT}</script>`]),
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

/** `index.html` with the head of a public page in its slot, and `<html>` in its language. */
export function withPublicHead(html: string, page: PublicPage, indexable: boolean): string {
  return withHead(html, htmlTag(page.lang), publicHead(page, indexable));
}

/** `index.html` as a page of the app. */
export function withAppHead(html: string): string {
  return withHead(html, APP_HTML_TAG, appHead());
}

/** Exchanges the head and the `<html>` tag of a built public page. */
function exchangeHead(
  html: string,
  from: PublicPage,
  htmlOpening: string,
  head: string,
  indexable: boolean,
): string {
  const current = publicHead(from, indexable);
  if (!html.includes(current) || !html.includes(htmlTag(from.lang))) {
    throw new Error(
      `The built index.html does not carry the head of ${publicPath(from)} as written`,
    );
  }
  return html.replace(htmlTag(from.lang), () => htmlOpening).replace(current, () => head);
}

/**
 * A built public page, made from another: the same scripts and
 * styles, with the head and the `<html>` tag exchanged. It fails when either is not found as
 * written, which would otherwise ship the wrong page's head without a word.
 */
export function asPublicPage(
  html: string,
  from: PublicPage,
  to: PublicPage,
  indexable: boolean,
): string {
  return exchangeHead(html, from, htmlTag(to.lang), publicHead(to, indexable), indexable);
}

/** The app's page, made from a built public page. */
export function asAppPage(html: string, from: PublicPage, indexable: boolean): string {
  return exchangeHead(html, from, APP_HTML_TAG, appHead(), indexable);
}

const EMPTY_ROOT = '<div id="root"></div>';

// Beside the page and not in the head, where Vite would rewrite it: see `exchangeHead`.
const HIDE_WITH_A_SESSION = '<style>[data-session] [data-prerendered]{display:none}</style>';

/** A page with its text as HTML where the app will draw it. */
export function withPublicBody(html: string, body: string): string {
  if (!html.includes(EMPTY_ROOT)) {
    throw new Error(`index.html has no ${EMPTY_ROOT} for the page's text`);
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

/** Every public page, each naming its translation. */
export function sitemapXml(): string {
  const urls = PUBLIC_PAGES.map(page =>
    [
      '  <url>',
      `    <loc>${pageUrl(page)}</loc>`,
      ...alternates(page.topic).map(
        ({ hreflang, href }) =>
          `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${href}" />`,
      ),
      '  </url>',
    ].join('\n'),
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
}

/** The file a page is built as. Pages serves `en.html` at `/en`, with no redirect. */
function fileOf(page: PublicPage): string | null {
  const path = publicPath(page);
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
  render: () => Promise<Record<string, string>> = renderLanding,
): Plugin {
  let indexable = false;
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
          return withPublicHead(html, ROOT_PAGE, indexable);
        }
        const page = publicPageOfPath(new URL(context.originalUrl, 'http://localhost').pathname);
        return page ? withPublicHead(html, page, indexable) : withAppHead(html);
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
      for (const page of PUBLIC_PAGES) {
        const fileName = fileOf(page);
        if (fileName) {
          const source = asPublicPage(html, ROOT_PAGE, page, indexable);
          const body = bodies[publicPath(page)];
          this.emitFile({ type: 'asset', fileName, source: withPublicBody(source, body) });
        }
      }
      const appPage = asAppPage(html, ROOT_PAGE, indexable);
      this.emitFile({ type: 'asset', fileName: 'app.html', source: appPage });
      this.emitFile({ type: 'asset', fileName: '404.html', source: appPage });
      this.emitFile({ type: 'asset', fileName: '_redirects', source: redirectsFile() });
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt(indexable) });
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml() });
      index.source = withPublicBody(html, bodies[publicPath(ROOT_PAGE)]);
    },
  };
}
