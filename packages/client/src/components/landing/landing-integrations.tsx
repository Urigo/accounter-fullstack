import type { ReactElement } from 'react';
import { LogoWall } from '../public/product-visuals.js';
import { useLandingContent } from './landing-i18n.js';
import { LandingIntro, LandingSection } from './landing-ui.js';

export function LandingIntegrations(): ReactElement {
  const { content } = useLandingContent();
  const { integrations } = content;

  return (
    <LandingSection id="integrations" tone="mist">
      <LandingIntro heading={integrations.heading} />
      <LogoWall groups={integrations.groups} className="mt-10 lg:mt-14" />
    </LandingSection>
  );
}
