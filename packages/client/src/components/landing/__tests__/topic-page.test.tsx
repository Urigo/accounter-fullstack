import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import {
  LANDING_SEO,
  PUBLIC_PAGES,
  publicPageOfPath,
  publicPath,
  TOPIC_IDS,
  TOPIC_SEO,
} from '../landing-seo.js';
import { TOPIC_CONTENT } from '../topic-content.js';
import { TopicPage } from '../topic-page.js';

vi.mock('../../../hooks/use-login.js', () => ({ useLogin: () => vi.fn() }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light', setTheme: vi.fn() }),
}));

const PAGES = TOPIC_IDS.flatMap(topic => (['he', 'en'] as const).map(lang => ({ topic, lang })));

describe('the addresses of the public pages', () => {
  it('are each read back as their own page, a trailing slash ignored', () => {
    for (const page of PUBLIC_PAGES) {
      expect(publicPageOfPath(publicPath(page))).toEqual(page);
      expect(publicPageOfPath(`${publicPath(page)}/`)).toEqual(page);
    }
  });

  it('are the only ones', () => {
    expect(publicPageOfPath('/charges')).toBeNull();
    expect(publicPageOfPath('/pcn874/more')).toBeNull();
    expect(publicPageOfPath('/he/pcn874')).toBeNull();
  });
});

describe('the topic text', () => {
  it.each(TOPIC_IDS)('says the same things about %s in both languages', topic => {
    const outline = (lang: 'he' | 'en') => {
      const { facts, sections, product, faq, sources } = TOPIC_CONTENT[lang][topic];
      return {
        facts: facts.length,
        sections: sections.map(({ paragraphs, table }) => ({
          paragraphs: paragraphs.length,
          codes: table?.rows.map(row => row.code),
        })),
        points: product.points.length,
        screen: product.screen,
        faq: faq.length,
        sources: sources.map(source => source.url),
      };
    };
    expect(outline('he')).toEqual(outline('en'));
  });

  it.each(PAGES)('fits a search result: $topic in $lang', ({ topic, lang }) => {
    const { title, description } = TOPIC_SEO[lang][topic];
    expect(title.length).toBeLessThanOrEqual(75);
    expect(description.length).toBeLessThanOrEqual(165);
  });
});

describe.each(PAGES)('the $topic page in $lang', ({ topic, lang }) => {
  const open = () =>
    renderWithRouter(<TopicPage />, { initialEntries: [publicPath({ lang, topic })] }).container;

  beforeEach(() => {
    document.title = 'Accounter';
  });

  it('is the page of its address', () => {
    const container = open();
    expect(document.documentElement.lang).toBe(lang);
    expect(document.documentElement.dir).toBe(LANDING_SEO[lang].dir);
    expect(document.title).toBe(TOPIC_SEO[lang][topic].title);
    const headlines = [...container.querySelectorAll('h1')].map(({ textContent }) => textContent);
    expect(headlines).toEqual([TOPIC_CONTENT[lang][topic].heading]);
  });

  it('says what Accounter does not do, and where the rules come from', () => {
    const container = open();
    const { product, sources } = TOPIC_CONTENT[lang][topic];
    expect(container.textContent).toContain(product.limits);
    for (const { url } of sources) {
      expect(container.querySelector(`a[href="${url}"]`), url).not.toBeNull();
    }
  });

  it('links to its translation, and to sections where they are: on the landing page', () => {
    const container = open();
    const other = lang === 'he' ? 'en' : 'he';
    expect(container.querySelector(`nav a[hreflang="${other}"]`)?.getAttribute('href')).toBe(
      publicPath({ lang: other, topic }),
    );
    expect(container.querySelector('a[href^="#"]')).toBeNull();
    const home = lang === 'he' ? '/' : '/en';
    expect(container.querySelector(`a[href="${home}#get-started"]`)).not.toBeNull();
  });
});
