import type { ReactElement } from 'react';
import { useLandingContent } from './landing-i18n.js';
import { Ltr, Section, SectionHeading } from './landing-ui.js';

/**
 * The product in one picture: two kinds of raw input become ledger records,
 * which become the files that get filed and the reports that stay current.
 * The stages are numbered because the order is the point.
 */
export function LandingHowItWorks(): ReactElement {
  const { content } = useLandingContent();
  const { how } = content;

  return (
    <Section id="how-it-works" tone="surface">
      <SectionHeading {...how.heading} />

      <ol className="mt-12 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-5">
        {content.pipelineStages.map((stage, index) => (
          <li key={stage.label} className="border-t-2 border-hc-fg pt-4">
            <div className="flex items-center justify-between text-hc-fg-3">
              <Ltr className="hc-code">{String(index + 1).padStart(2, '0')}</Ltr>
              <stage.icon className="size-4" aria-hidden="true" />
            </div>
            <h3 className="mt-6 font-hc-serif text-2xl text-hc-fg">{stage.label}</h3>
            <p className="hc-body-dense mt-2 text-hc-fg-2">{stage.caption}</p>
          </li>
        ))}
      </ol>

      <p className="hc-body-dense mt-10 flex items-center gap-2 text-hc-fg-2">
        <span className="relative flex size-2" aria-hidden="true">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-hc-success opacity-60 motion-reduce:hidden" />
          <span className="relative inline-flex size-2 rounded-full bg-hc-success" />
        </span>
        {how.note}
      </p>
    </Section>
  );
}
