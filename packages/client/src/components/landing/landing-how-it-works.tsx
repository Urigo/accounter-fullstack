import type { ReactElement } from 'react';
import { StageVisuals } from '../public/product-visuals.js';
import { ProductTabs } from '../public/tabs.js';
import { useLandingContent } from './landing-i18n.js';
import { LandingIntro, LandingSection } from './landing-ui.js';

/**
 * The product in one line: two kinds of raw input become ledger records, which become the files
 * that get filed and the reports that stay current.
 */
export function LandingHowItWorks(): ReactElement {
  const { content } = useLandingContent();
  const { how } = content;

  return (
    <LandingSection id="how-it-works" tone="paper">
      <LandingIntro heading={how.heading} align="center" />

      <ProductTabs
        className="mt-10"
        ariaLabel={how.heading.title}
        tabListClassName="sm:justify-center"
        tabs={how.stages.map(stage => ({
          id: stage.id,
          label: stage.label,
          panel: <StageVisuals stage={stage} content={content} />,
        }))}
      />

      <p className="mt-8 max-w-2xl text-base leading-relaxed text-[var(--pub-fg-2)]">{how.note}</p>
    </LandingSection>
  );
}
