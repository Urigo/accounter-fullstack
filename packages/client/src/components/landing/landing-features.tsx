import type { ReactElement } from 'react';
import { useLandingContent } from './landing-i18n.js';
import { NewTag, Section, SectionHeading, Tag } from './landing-ui.js';

export function LandingFeatures(): ReactElement {
  const { content } = useLandingContent();
  const { features } = content;

  return (
    <Section id="features" tone="surface">
      <SectionHeading {...features.heading} />

      {/* One sheet ruled into cells: the gaps are the rules. */}
      <div className="mt-12 grid gap-px overflow-hidden rounded-hc-lg bg-hc-line inset-ring inset-ring-hc-line sm:grid-cols-2 lg:grid-cols-3">
        {features.items.map(feature => (
          <article key={feature.title} className="bg-hc-surface p-5">
            <div className="flex items-center justify-between gap-3">
              <feature.icon className="size-5 text-hc-fg-3" aria-hidden="true" />
              {feature.isNew ? <NewTag /> : null}
            </div>
            <h3 className="hc-heading mt-4 text-hc-fg">{feature.title}</h3>
            <p className="hc-voice-body mt-1.5 text-hc-fg-2">{feature.description}</p>
          </article>
        ))}
      </div>

      <ul className="mt-6 flex flex-wrap gap-2">
        {features.chips.map(chip => (
          <li key={chip}>
            <Tag>{chip}</Tag>
          </li>
        ))}
      </ul>
    </Section>
  );
}
