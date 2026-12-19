import { useEffect, type ReactElement } from 'react';
import { LandingAgents } from './landing-agents.js';
import { LandingCompliance } from './landing-compliance.js';
import { LandingFeatures } from './landing-features.js';
import { LandingFooter } from './landing-footer.js';
import { LandingHero } from './landing-hero.js';
import { LandingHowItWorks } from './landing-how-it-works.js';
import { LandingLangProvider, useLandingContent } from './landing-i18n.js';
import { LandingIntegrations } from './landing-integrations.js';
import { LandingNav } from './landing-nav.js';
import { LandingOpenSource } from './landing-open-source.js';
import { LandingPayroll } from './landing-payroll.js';
import { LandingRoadmap } from './landing-roadmap.js';
import { LandingRoles } from './landing-roles.js';
import './landing.css';

/**
 * Public marketing page served at `/` to visitors without a session.
 *
 * Static by design: no GraphQL, no loaders, no viewer lookup. `LandingRoute`
 * decides whether this renders at all, so nothing here needs to know about auth
 * beyond the request-access link.
 *
 * Bilingual (Hebrew default) — see `landing-i18n.tsx`. Direction is set on the
 * page root, not on `<html>`, so the rest of the app is unaffected.
 *
 * Drawn with Honeycomb, the design system of GraphQL Hive's console: the tokens
 * and fonts arrive with `landing.css`, and `data-theme` on the page root (and on
 * the two dark sections) picks their values. See `styles/honeycomb/README.md`.
 */
export function LandingPage(): ReactElement {
  // The app shell locks scrolling on `.dashboard` screens via `h-screen overflow-hidden`,
  // and the base styles leave whatever the previous route set. Make sure a
  // full-page document scrolls normally when this route takes over.
  useEffect(() => {
    const { overflow } = document.body.style;
    document.body.style.overflow = 'auto';
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  return (
    <LandingLangProvider>
      <LandingDocument />
    </LandingLangProvider>
  );
}

function LandingDocument(): ReactElement {
  const { lang, content } = useLandingContent();

  return (
    <div
      dir={content.dir}
      lang={lang}
      data-theme="light"
      className="min-h-screen bg-hc-canvas font-hc-sans tracking-normal text-hc-fg antialiased"
    >
      <LandingNav />
      <main>
        <LandingHero />
        <LandingHowItWorks />
        <LandingRoles />
        <LandingPayroll />
        <LandingAgents />
        <LandingFeatures />
        <LandingCompliance />
        <LandingIntegrations />
        <LandingRoadmap />
        <LandingOpenSource />
      </main>
      <LandingFooter />
    </div>
  );
}
