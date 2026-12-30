import type { ReactElement } from 'react';
import { useLandingContent } from './landing-i18n.js';
import { SplitSection } from './landing-ui.js';

export function LandingRoles(): ReactElement {
  const { content } = useLandingContent();
  const { roles } = content;

  return (
    <SplitSection tone="surface" heading={roles.heading}>
      <dl className="border-b border-hc-line">
        {roles.items.map(role => (
          <div
            key={role.title}
            className="flex flex-col gap-1 border-t border-hc-line py-4 sm:flex-row sm:gap-6"
          >
            <dt className="font-hc-serif text-xl text-hc-fg sm:w-44 sm:shrink-0">{role.title}</dt>
            <dd className="hc-voice-body text-hc-fg-2">{role.description}</dd>
          </div>
        ))}
      </dl>
    </SplitSection>
  );
}
