import type { ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { DisplayHeading, Lede } from '../public/primitives.js';
import { useLandingContent } from './landing-i18n.js';
import { LANDING_SEO } from './landing-seo.js';
import { LandingSection } from './landing-ui.js';

/**
 * The questions are the ones search engines are given as structured data (`landing-seo.ts`), so
 * the page and its markup cannot say different things. Native `details`: every answer is in the
 * document, open or not.
 */
export function LandingFaq(): ReactElement {
  const { lang, content } = useLandingContent();
  const entries = LANDING_SEO[lang].faq;
  const { heading } = content.faq;

  return (
    <LandingSection id="faq" tone="paper">
      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-12">
        <div className="lg:sticky lg:top-24 lg:col-span-4 lg:self-start">
          <DisplayHeading as="h2" size="h2">
            {heading.title}
          </DisplayHeading>
          {heading.description ? (
            <Lede className="mt-4 max-w-md">{heading.description}</Lede>
          ) : null}
        </div>

        <div className="border-b border-[var(--pub-line)] lg:col-span-8">
          {entries.map((entry, index) => (
            <details
              key={entry.question}
              open={index === 0}
              className="group border-t border-[var(--pub-line)]"
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-sm py-5 text-start text-lg leading-snug font-semibold text-[var(--pub-fg)] sm:text-xl [&::-webkit-details-marker]:hidden">
                {entry.question}
                <Plus
                  className="size-5 shrink-0 text-[var(--pub-fg-3)] transition-transform duration-200 group-open:rotate-45"
                  aria-hidden="true"
                />
              </summary>
              <p className="pub-faq-answer max-w-2xl pb-6 text-base leading-relaxed text-[var(--pub-fg-2)]">
                {entry.answer}
              </p>
            </details>
          ))}
        </div>
      </div>
    </LandingSection>
  );
}
