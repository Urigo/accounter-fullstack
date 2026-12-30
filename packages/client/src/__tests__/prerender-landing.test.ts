// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { renderLanding } from '../../prerender-landing.js';
import { LANDING_SEO, PUBLIC_PAGES, publicPath } from '../components/landing/landing-seo.js';
import { TOPIC_CONTENT } from '../components/landing/topic-content.js';

describe('renderLanding', () => {
  // It starts Vite to load the page's modules, which is slow on a busy machine.
  it('writes the whole page in each language, from its headline to its questions', async () => {
    const pages = await renderLanding();
    for (const page of PUBLIC_PAGES) {
      const { lang, topic } = page;
      const html = pages[publicPath(page)];
      expect(html.match(/<h1/g)).toHaveLength(1);
      expect(html).toContain(`lang="${lang}"`);
      const { faq } = topic ? TOPIC_CONTENT[lang][topic] : LANDING_SEO[lang];
      for (const { question } of faq) {
        expect(html).toContain(question);
      }
    }
  }, 60_000);
});
