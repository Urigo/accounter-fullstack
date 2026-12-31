import type { ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { useLandingContent } from './landing-i18n.js';
import { LANDING_SEO, type FaqEntry } from './landing-seo.js';
import { SplitSection } from './landing-ui.js';

/**
 * The questions are the ones search engines are given as structured data (`landing-seo.ts`), so
 * the page and its markup cannot say different things. Native `details`: every answer is in the
 * document, open or not.
 */
export function LandingFaq(): ReactElement {
  const { lang, content } = useLandingContent();

  return (
    <SplitSection id="faq" heading={content.faq.heading}>
      <FaqList entries={LANDING_SEO[lang].faq} />
    </SplitSection>
  );
}

export function FaqList({ entries }: { entries: FaqEntry[] }): ReactElement {
  return (
    <div className="border-b border-hc-line">
      {entries.map((entry, index) => (
        <details key={entry.question} open={index === 0} className="group border-t border-hc-line">
          <summary className="hc-focus flex cursor-pointer list-none items-center justify-between gap-4 rounded-hc-sm py-4 font-hc-serif text-xl text-hc-fg [&::-webkit-details-marker]:hidden">
            {entry.question}
            <Plus
              className="size-4 shrink-0 text-hc-fg-3 transition-transform group-open:rotate-45"
              aria-hidden="true"
            />
          </summary>
          <p className="hc-voice-body max-w-2xl pb-5 text-hc-fg-2">{entry.answer}</p>
        </details>
      ))}
    </div>
  );
}
