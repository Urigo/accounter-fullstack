import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  asAppPage,
  inLanguage,
  LANDING_HEAD_SLOT,
  landingHead,
  landingHeadPlugin,
  landingStructuredData,
  robotsTxt,
  sitemapXml,
  withAppHead,
  withLandingBody,
  withLandingHead,
} from '../../landing-head.js';
import { LANDING_SEO } from '../components/landing/landing-seo.js';

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    ${LANDING_HEAD_SLOT}
  </head>
  <body><div id="root"></div></body>
</html>`;

function headOf(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

function hrefs(page: Document, selector: string): Record<string, string | null> {
  return Object.fromEntries(
    [...page.querySelectorAll(selector)].map(link => [
      link.getAttribute('hreflang'),
      link.getAttribute('href'),
    ]),
  );
}

describe('the real index.html', () => {
  it('has the slot the landing head is written into, and no title of its own', () => {
    const html = readFileSync(path.resolve(import.meta.dirname, '../../index.html'), 'utf8');
    expect(html).toContain(LANDING_HEAD_SLOT);
    expect(html).not.toContain('<title>');
    expect(() => withLandingHead(html, 'he', true)).not.toThrow();
  });
});

describe('withLandingHead', () => {
  it('writes the Hebrew page for the root address', () => {
    const page = headOf(withLandingHead(PAGE, 'he', true));

    expect(page.documentElement.lang).toBe('he');
    expect(page.documentElement.dir).toBe('rtl');
    expect(page.title).toBe(LANDING_SEO.he.title);
    expect(page.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(
      LANDING_SEO.he.description,
    );
    expect(page.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://www.accounter.tax/',
    );
    expect(hrefs(page, 'link[rel="alternate"]')).toEqual({
      he: 'https://www.accounter.tax/',
      en: 'https://www.accounter.tax/en',
      'x-default': 'https://www.accounter.tax/en',
    });
    // A link preview needs the picture's whole address, and its size to show it large at once.
    expect(page.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(
      'https://www.accounter.tax/og-he.png',
    );
    expect(page.querySelector('meta[name="twitter:card"]')?.getAttribute('content')).toBe(
      'summary_large_image',
    );
    expect(page.querySelector('meta[name="robots"]')).toBeNull();
  });

  it('asks not to be indexed anywhere but production', () => {
    const page = headOf(withLandingHead(PAGE, 'en', false));
    expect(page.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe(
      'noindex, nofollow',
    );
  });

  it('stops the build when the page has no slot', () => {
    expect(() => withLandingHead(PAGE.replace(LANDING_HEAD_SLOT, ''), 'he', true)).toThrow(
      /landing-head/,
    );
  });
});

describe('inLanguage', () => {
  it('makes the English page out of the built Hebrew one', () => {
    const built = withLandingHead(PAGE, 'he', true).replace(
      '</head>',
      '<script type="module" src="/assets/index-abc.js"></script></head>',
    );
    const english = inLanguage(built, 'he', 'en', true);
    const page = headOf(english);

    expect(page.documentElement.lang).toBe('en');
    expect(page.documentElement.dir).toBe('ltr');
    expect(page.title).toBe(LANDING_SEO.en.title);
    expect(page.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://www.accounter.tax/en',
    );
    expect(page.querySelector('meta[property="og:locale"]')?.getAttribute('content')).toBe('en_US');
    // The same app: only the head changed.
    expect(english).toContain('/assets/index-abc.js');
    expect(english).not.toContain(LANDING_SEO.he.title);
  });

  it('fails when the built page no longer carries the head as it was written', () => {
    const built = withLandingHead(PAGE, 'he', true).replace('og:site_name', 'og:site');
    expect(() => inLanguage(built, 'he', 'en', true)).toThrow(/landing head/);
  });
});

describe('structured data', () => {
  it('is JSON a parser reads back, with the questions the page shows', () => {
    const page = headOf(withLandingHead(PAGE, 'en', true));
    const script = page.querySelector('script[type="application/ld+json"]');
    const data = JSON.parse(script?.textContent ?? '') as { '@graph': Record<string, unknown>[] };

    expect(data).toEqual(landingStructuredData('en'));
    const faq = data['@graph'].find(node => node['@type'] === 'FAQPage') as {
      mainEntity: { name: string; acceptedAnswer: { text: string } }[];
    };
    expect(faq.mainEntity.map(entry => [entry.name, entry.acceptedAnswer.text])).toEqual(
      LANDING_SEO.en.faq.map(entry => [entry.question, entry.answer]),
    );
  });

  it('cannot close its own script tag', () => {
    expect(landingHead('he', true).match(/<\/script>/g)).toHaveLength(2);
  });
});

describe("the app's own pages", () => {
  const built = withLandingHead(PAGE, 'he', true);

  it.each([
    ['from index.html', withAppHead(PAGE)],
    ['from the built landing page', asAppPage(built, 'he', true)],
  ])('ask not to be indexed and claim nothing of the landing page, made %s', (_from, html) => {
    const page = headOf(html);
    expect(page.title).toBe('Accounter');
    expect(page.documentElement.lang).toBe('en');
    expect(page.documentElement.dir).toBe('ltr');
    expect(page.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex');
    expect(page.querySelector('meta[name="description"]')).toBeNull();
    expect(page.querySelector('link[rel="canonical"], link[rel="alternate"]')).toBeNull();
    expect(page.querySelector('script[type="application/ld+json"]')).toBeNull();
    expect(page.querySelector('meta[property="og:url"]')).toBeNull();
    // A shared link to the app still previews as Accounter.
    expect(page.querySelector('meta[property="og:image"]')).not.toBeNull();
  });
});

describe('the landing page written into the HTML', () => {
  it('goes where the app draws, as written', () => {
    const page = headOf(withLandingBody(PAGE, '<h1>$& headline</h1>'));
    expect(page.querySelector('#root > [data-prerendered] > h1')?.textContent).toBe('$& headline');
  });

  it('stops the build when there is nowhere to put it', () => {
    expect(() => withLandingBody('<body></body>', '')).toThrow(/root/);
  });

  function openWith(entries: Record<string, string> | null): string | undefined {
    const page = headOf(withLandingHead(PAGE, 'he', true));
    const script = [...page.querySelectorAll('script:not([type])')].at(-1)?.textContent ?? '';
    if (entries) {
      const stored = Object.defineProperty({ ...entries }, 'getItem', {
        value: (key: string) => entries[key] ?? null,
      });
      runInNewContext(script, { localStorage: stored, document: page });
    } else {
      runInNewContext(script, { document: page });
    }
    return page.documentElement.dataset.session;
  }

  it.each([
    ["Accounter's own", { 'accounter:session': '{"email":"dana@example.com"}' }],
    ["Auth0's", { '@@auth0spajs@@::id::audience::scope': '{}' }],
  ])('stays hidden for someone with a session of %s, who is sent into the app', (_of, stored) => {
    expect(openWith(stored)).toBe('');
  });

  it.each([
    ['nothing is stored', {}],
    ['only other things are', { 'accounter-theme': 'dark' }],
    ['the server refused the session', { 'accounter:session': '"ended"' }],
    ['storage is blocked', null],
  ])('is shown when %s', (_when, stored) => {
    expect(openWith(stored)).toBeUndefined();
  });
});

describe('robots.txt and the sitemap', () => {
  it('welcomes crawlers on production and names the sitemap', () => {
    expect(robotsTxt(true)).toBe(
      'User-agent: *\nAllow: /\n\nSitemap: https://www.accounter.tax/sitemap.xml\n',
    );
  });

  it('turns crawlers away from every other build', () => {
    expect(robotsTxt(false)).toBe('User-agent: *\nDisallow: /\n');
  });

  it('lists both pages, each with its translations', () => {
    const sitemap = new DOMParser().parseFromString(sitemapXml(), 'application/xml');
    expect([...sitemap.querySelectorAll('loc')].map(loc => loc.textContent)).toEqual([
      'https://www.accounter.tax/',
      'https://www.accounter.tax/en',
    ]);
    expect(sitemapXml().match(/hreflang="x-default"/g)).toHaveLength(2);
  });
});

describe('landingHeadPlugin', () => {
  type Emitted = { fileName: string; source: string };
  type Hooks = {
    configResolved: (config: { command: string; mode: string }) => void;
    transformIndexHtml: {
      handler: (html: string, context: { originalUrl?: string }) => string;
    };
    generateBundle: (
      this: { emitFile: (file: Emitted) => void },
      options: unknown,
      bundle: Record<string, { type: string; source: string }>,
    ) => Promise<void>;
  };

  const plugin = (): Hooks =>
    landingHeadPlugin(() =>
      Promise.resolve({ he: '<h1>כותרת</h1>', en: '<h1>Headline</h1>' }),
    ) as unknown as Hooks;

  async function build(mode: string): Promise<Record<string, string>> {
    const hooks = plugin();
    hooks.configResolved({ command: 'build', mode });
    const index = { type: 'asset', source: hooks.transformIndexHtml.handler(PAGE, {}) };
    const files: Record<string, string> = {};
    await hooks.generateBundle.call(
      { emitFile: file => void (files[file.fileName] = file.source) },
      undefined,
      { 'index.html': index },
    );
    return { ...files, 'index.html': index.source };
  }

  it('builds the Hebrew page at the root and the English one as en.html, with their text', async () => {
    const files = await build('production');

    expect(Object.keys(files).sort()).toEqual([
      '404.html',
      '_redirects',
      'app.html',
      'en.html',
      'index.html',
      'robots.txt',
      'sitemap.xml',
    ]);
    const hebrew = headOf(files['index.html']);
    expect(hebrew.documentElement.lang).toBe('he');
    expect(hebrew.querySelector('#root h1')?.textContent).toBe('כותרת');
    const english = headOf(files['en.html']);
    expect(english.documentElement.lang).toBe('en');
    expect(english.querySelector('#root h1')?.textContent).toBe('Headline');
    expect(english.querySelector('meta[name="robots"]')).toBeNull();
    expect(files['robots.txt']).toContain('Allow: /');
  });

  it('gives the app and unknown addresses an empty page that is not indexed', async () => {
    const files = await build('production');
    for (const name of ['app.html', '404.html']) {
      const page = headOf(files[name]);
      expect(page.querySelector('#root')?.childElementCount).toBe(0);
      expect(page.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex');
    }
  });

  it('keeps a staging build out of search engines', async () => {
    const files = await build('staging');

    expect(files['index.html']).toContain('noindex, nofollow');
    expect(files['en.html']).toContain('noindex, nofollow');
    expect(files['robots.txt']).toContain('Disallow: /');
  });

  it('gives the dev server the head of the address that was asked for', () => {
    const hooks = plugin();
    hooks.configResolved({ command: 'serve', mode: 'development' });

    expect(headOf(hooks.transformIndexHtml.handler(PAGE, { originalUrl: '/en' })).title).toBe(
      LANDING_SEO.en.title,
    );
    expect(
      headOf(hooks.transformIndexHtml.handler(PAGE, { originalUrl: '/charges?x=1' })).title,
    ).toBe('Accounter');
    // A dev server is never for a search engine, whatever its mode.
    expect(hooks.transformIndexHtml.handler(PAGE, { originalUrl: '/' })).toContain('noindex');
  });

  it('stops the build when index.html is not in the bundle to copy', async () => {
    const hooks = plugin();
    hooks.configResolved({ command: 'build', mode: 'production' });
    await expect(
      hooks.generateBundle.call({ emitFile: () => {} }, undefined, {}),
    ).rejects.toThrow(/index\.html/);
  });
});
