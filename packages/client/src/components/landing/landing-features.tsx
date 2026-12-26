import type { ReactElement } from 'react';
import { useLandingContent } from './landing-i18n.js';
import { LandingRoles } from './landing-roles.js';
import { LandingScreen } from './landing-screen.js';
import { LandingIntro, LandingSection } from './landing-ui.js';

/**
 * What a company's books need beyond the pipeline: one real customer-page moment, then the rest of
 * the capabilities as a plain editorial index, and the people who share the ledger.
 */
export function LandingFeatures(): ReactElement {
  const { content } = useLandingContent();
  const { features } = content;
  const customer = features.items.find(item => item.visual === 'customer');
  const capabilities = features.items.filter(item => item.visual !== 'customer');

  return (
    <LandingSection id="features" tone="mist">
      <LandingIntro heading={features.heading} align="center" />

      {customer ? (
        <div className="mt-10 grid items-center gap-10 lg:mt-14 lg:grid-cols-12 lg:gap-12">
          <div className="min-w-0 lg:col-span-5">
            <h3 className="pub-h3 text-[var(--pub-fg)]">{customer.title}</h3>
            <p className="mt-4 max-w-md text-base leading-relaxed text-[var(--pub-fg-2)]">
              {customer.description}
            </p>
          </div>
          <div className="min-w-0 lg:col-span-7">
            <LandingScreen name="business" reveal />
          </div>
        </div>
      ) : null}

      <ul className="mt-16 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:mt-24 lg:grid-cols-3">
        {capabilities.map(item => (
          <li key={item.title} className="border-t border-[var(--pub-line)] pt-5">
            <h3 className="text-lg font-semibold text-[var(--pub-fg)]">{item.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-[var(--pub-fg-2)]">
              {item.description}
            </p>
          </li>
        ))}
      </ul>

      <LandingRoles />
    </LandingSection>
  );
}
