import type { ReactElement } from 'react';
import { useLandingContent } from './landing-i18n.js';
import { Section, SectionHeading, Tag } from './landing-ui.js';

export function LandingIntegrations(): ReactElement {
  const { content } = useLandingContent();
  const { integrations } = content;

  return (
    <Section id="integrations" tone="surface">
      <SectionHeading {...integrations.heading} />

      <dl className="mt-12 border-t border-hc-line">
        {integrations.groups.map(group => (
          <div
            key={group.title}
            className="flex flex-col gap-3 border-b border-hc-line py-4 sm:flex-row sm:items-center"
          >
            <dt className="hc-heading text-hc-fg sm:w-56 sm:shrink-0">{group.title}</dt>
            <dd className="flex flex-wrap gap-2">
              {group.items.map(item => (
                <Tag key={item} tone="outline" className="h-7 px-2.5">
                  {item}
                </Tag>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}
