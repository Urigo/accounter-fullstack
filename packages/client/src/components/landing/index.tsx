import { useEffect, type ReactElement } from 'react';
import { useLocation } from 'react-router';
import { LandingAccess } from './landing-access.js';
import { LandingAgents } from './landing-agents.js';
import { LandingCompliance } from './landing-compliance.js';
import { LandingFaq } from './landing-faq.js';
import { LandingFeatures } from './landing-features.js';
import { LandingHero } from './landing-hero.js';
import { LandingHowItWorks } from './landing-how-it-works.js';
import { LandingLangProvider } from './landing-i18n.js';
import { LandingIntegrations } from './landing-integrations.js';
import { LandingOpenSource } from './landing-open-source.js';
import { LandingPayroll } from './landing-payroll.js';
import { LandingRoadmap } from './landing-roadmap.js';
import { LandingRoles } from './landing-roles.js';
import { landingLangOfPath } from './landing-seo.js';
import { PublicDocument, usePageScroll } from './public-document.js';

/**
 * Public marketing page, served to visitors without a session: Hebrew at `/`
 * and English at `/en`.
 *
 * Static by design: no GraphQL, no loaders, no viewer lookup. `LandingRoute`
 * decides whether this renders at all, so nothing here needs to know about auth
 * beyond the Log in button.
 *
 * Direction is set on the page root as well as on the document, so the page
 * reads right from its first render.
 *
 * Drawn with Honeycomb, the design system of GraphQL Hive's console: the tokens
 * and fonts are loaded for the whole app, and the page follows the app's light
 * or dark theme (the switch is in the nav). See `styles/honeycomb/README.md`.
 */
export function LandingPage(): ReactElement {
  // One component for both addresses, so moving between the languages updates the page in place.
  const lang = landingLangOfPath(useLocation().pathname) ?? 'he';

  usePageScroll();

  // Arriving at a section (`/en#get-started`, from the login screen or a shared link): the page is
  // drawn after the document has loaded, when the browser's own jump to the anchor has already
  // found nothing. Once, on arrival: links inside the page are the browser's to follow.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) {
      document.getElementById(id)?.scrollIntoView();
    }
  }, []);

  return (
    <LandingLangProvider lang={lang}>
      <LandingDocument />
    </LandingLangProvider>
  );
}

function LandingDocument(): ReactElement {
  return (
    <PublicDocument>
      <LandingHero />
      <LandingHowItWorks />
      <LandingCompliance />
      <LandingPayroll />
      <LandingFeatures />
      <LandingRoles />
      <LandingAgents />
      <LandingIntegrations />
      <LandingOpenSource />
      <LandingRoadmap />
      <LandingAccess />
      <LandingFaq />
    </PublicDocument>
  );
}
