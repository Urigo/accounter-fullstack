import type { ReactElement } from 'react';
import { useLandingContent } from './landing-i18n.js';
import { Ltr, Section, SectionHeading } from './landing-ui.js';

/**
 * The product in one line: two kinds of raw input become ledger records, which
 * become the files that get filed and the reports that stay current. The stages
 * are numbered because the order is the point.
 */
export function LandingHowItWorks(): ReactElement {
  const { content } = useLandingContent();
  const { how } = content;

  return (
    <Section id="how-it-works" tone="surface">
      <SectionHeading {...how.heading} />

      {/* One strip ruled into cells: the gaps are the rules. */}
      <ol className="mt-12 grid gap-px overflow-hidden rounded-hc-lg bg-hc-line inset-ring inset-ring-hc-line sm:grid-cols-2 lg:grid-cols-5">
        {how.stages.map((stage, index) => (
          <li key={stage.label} className="bg-hc-surface p-5">
            <Ltr className="hc-code text-hc-fg-3">{String(index + 1).padStart(2, '0')}</Ltr>
            <h3 className="mt-4 font-hc-serif text-2xl text-hc-fg">{stage.label}</h3>
            <p className="hc-body-dense mt-2 text-hc-fg-2">{stage.caption}</p>
          </li>
        ))}
      </ol>

      <p className="hc-body-dense mt-6 text-hc-fg-2">{how.note}</p>
    </Section>
  );
}
