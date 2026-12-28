import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  inLanguage,
  LANDING_HEAD_SLOT,
  landingHead,
  landingHeadPlugin,
  landingStructuredData,
  robotsTxt,
  sitemapXml,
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


describe('search result limits', () => {
  it.each(['he', 'en'] as const)('keeps the %s title and description within what search shows', lang => {
    const seo = LANDING_SEO[lang];
    expect(seo.title.length).toBeLessThanOrEqual(60);
    expect(seo.description.length).toBeLessThanOrEqual(160);
    expect(seo.description.length).toBeGreaterThanOrEqual(110);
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
    expect(page.querySelector('meta[name="twitter:image"]')?.getAttribute('content')).toBe(
      'https://www.accounter.tax/og-he.png',
    );
    expect(page.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#f4f7fc');
    expect(page.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe(
      'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    );
    expect(page.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(
      LANDING_SEO.he.description,
    );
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
    expect(data['@graph'].map(node => node['@type'])).toEqual([
      'Organization',
      'WebSite',
      'WebPage',
      'SoftwareApplication',
      'FAQPage',
    ]);
    const software = data['@graph'].find(node => node['@type'] === 'SoftwareApplication') as {
      featureList: string[];
      inLanguage: string;
    };
    expect(software.inLanguage).toBe('en');
    expect(software.featureList.length).toBeGreaterThanOrEqual(10);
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

describe("the script for the app's own addresses", () => {
  function open(pathname: string): Document {
    const page = headOf(withLandingHead(PAGE, 'he', true));
    const scripts = [...page.querySelectorAll('script:not([type])')];
    runInNewContext(scripts.at(-1)?.textContent ?? '', { location: { pathname }, document: page });
    return page;
  }

  it.each(['/', '/en', '/en/'])('leaves the landing page at %s as it was served', pathname => {
    const page = open(pathname);
    expect(page.title).toBe(LANDING_SEO.he.title);
    expect(page.querySelector('link[rel="canonical"]')).not.toBeNull();
    expect(page.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain(
      'index, follow',
    );
  });

  it.each(['/charges', '/login', '/english'])(
    'takes the landing claims back at %s and asks not to be indexed',
    pathname => {
      const page = open(pathname);
      expect(page.title).toBe('Accounter');
      expect(page.documentElement.lang).toBe('en');
      expect(page.documentElement.dir).toBe('ltr');
      expect(page.querySelectorAll('[data-landing]')).toHaveLength(0);
      expect(page.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex');
      // A shared link to the app still previews as Accounter.
      expect(page.querySelector('meta[property="og:image"]')).not.toBeNull();
    },
  );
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
    ) => void;
  };

  function build(mode: string): { hooks: Hooks; emitted: Emitted[]; index: string } {
    const hooks = landingHeadPlugin() as unknown as Hooks;
    hooks.configResolved({ command: 'build', mode });
    const index = hooks.transformIndexHtml.handler(PAGE, {});
    const emitted: Emitted[] = [];
    hooks.generateBundle.call({ emitFile: file => emitted.push(file) }, undefined, {
      'index.html': { type: 'asset', source: index },
    });
    return { hooks, emitted, index };
  }

  it('builds the Hebrew page at the root and the English one as en.html', () => {
    const { emitted, index } = build('production');

    expect(headOf(index).documentElement.lang).toBe('he');
    expect(emitted.map(file => file.fileName)).toEqual(['en.html', 'robots.txt', 'sitemap.xml']);
    const english = headOf(emitted[0].source);
    expect(english.documentElement.lang).toBe('en');
    expect(english.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain(
      'index, follow',
    );
    expect(emitted[1].source).toContain('Allow: /');
  });

  it('keeps a staging build out of search engines', () => {
    const { emitted, index } = build('staging');

    expect(index).toContain('noindex, nofollow');
    expect(emitted[0].source).toContain('noindex, nofollow');
    expect(emitted[1].source).toContain('Disallow: /');
  });

  it('gives the dev server the head of the address that was asked for', () => {
    const hooks = landingHeadPlugin() as unknown as Hooks;
    hooks.configResolved({ command: 'serve', mode: 'development' });

    expect(headOf(hooks.transformIndexHtml.handler(PAGE, { originalUrl: '/en' })).title).toBe(
      LANDING_SEO.en.title,
    );
    expect(
      headOf(hooks.transformIndexHtml.handler(PAGE, { originalUrl: '/charges?x=1' })).title,
    ).toBe(LANDING_SEO.he.title);
    // A dev server is never for a search engine, whatever its mode.
    expect(hooks.transformIndexHtml.handler(PAGE, { originalUrl: '/' })).toContain('noindex');
  });

  it('stops the build when index.html is not in the bundle to copy', () => {
    const hooks = landingHeadPlugin() as unknown as Hooks;
    hooks.configResolved({ command: 'build', mode: 'production' });
    expect(() => hooks.generateBundle.call({ emitFile: () => {} }, undefined, {})).toThrow(
      /index\.html/,
    );
  });
});
