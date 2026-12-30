// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { renderLanding } from '../../prerender-landing.js';
import { LANDING_SEO } from '../components/landing/landing-seo.js';

describe('renderLanding', () => {
  // It starts Vite to load the page's modules, which is slow on a busy machine.
  it('writes the whole page in each language, from its headline to its questions', async () => {
    const pages = await renderLanding();
    for (const lang of ['he', 'en'] as const) {
      expect(pages[lang].match(/<h1/g)).toHaveLength(1);
      expect(pages[lang]).toContain(`lang="${lang}"`);
      for (const { question } of LANDING_SEO[lang].faq) {
        expect(pages[lang]).toContain(question);
      }
    }
  }, 60_000);
});
