import type { ReactElement } from 'react';
import { useLandingContent } from './landing-i18n.js';
import { LandingScreen } from './landing-screen.js';
import { SplitSection } from './landing-ui.js';

/** A list to read down, not a wall of cards: each line is one thing the books already do. */
export function LandingFeatures(): ReactElement {
  const { content } = useLandingContent();
  const { features } = content;

  return (
    <SplitSection
      id="features"
      heading={features.heading}
      after={<LandingScreen name="business" className="mt-14" />}
    >
      <dl className="grid gap-x-10 sm:grid-cols-2">
        {features.items.map(feature => (
          <div key={feature.title} className="border-t border-hc-line py-4">
            <dt className="hc-heading text-hc-fg">{feature.title}</dt>
            <dd className="hc-voice-body mt-1 text-hc-fg-2">{feature.description}</dd>
          </div>
        ))}
      </dl>
    </SplitSection>
  );
}
