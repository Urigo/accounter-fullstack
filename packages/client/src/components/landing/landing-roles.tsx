import type { ReactElement } from 'react';
import { useLandingContent } from './landing-i18n.js';
import { IconTile, Section, SectionHeading } from './landing-ui.js';

export function LandingRoles(): ReactElement {
  const { content } = useLandingContent();
  const { roles } = content;

  return (
    <Section>
      <SectionHeading {...roles.heading} />

      <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {roles.items.map(role => (
          <article
            key={role.title}
            className="flex flex-col rounded-hc-lg bg-hc-surface p-5 shadow-hc-card"
          >
            <div className="flex items-center gap-3">
              <IconTile>
                <role.icon />
              </IconTile>
              <h3 className="hc-heading text-hc-fg">{role.title}</h3>
            </div>
            <p className="hc-voice-body mt-3 grow text-hc-fg-2">{role.description}</p>
            <p className="hc-label mt-4 border-t border-hc-line-subtle pt-3 font-normal text-hc-fg-3">
              {role.replaces}
            </p>
          </article>
        ))}
      </div>
    </Section>
  );
}
