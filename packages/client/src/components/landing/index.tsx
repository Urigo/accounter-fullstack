import { useEffect, type ReactElement } from 'react';
import { useLocation } from 'react-router';
import { AccounterAbacus3D } from '../public/accounter-abacus-3d.js';
import { LandingAccess } from './landing-access.js';
import { LandingAgents } from './landing-agents.js';
import { LandingBackToTop } from './landing-back-to-top.js';
import { LandingCompliance } from './landing-compliance.js';
import { LandingFaq } from './landing-faq.js';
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
import { landingLangOfPath } from './landing-seo.js';
import { LandingTicker } from './landing-ticker.js';
import '../../styles/public.css';

/**
 * Public marketing page, served to visitors without a session: Hebrew at `/`
 * and English at `/en`.
 *
 * Static by design: no GraphQL, no loaders, no viewer lookup. `LandingRoute`
 * decides whether this renders at all, so nothing here needs to know about auth
 * beyond the Log in button.
 *
 * Direction is set on the page root as well as on the document, so the page
 * reads right from its first render. Its visual language is Paper, Ink & Cobalt
 * (`styles/public.css`), scoped under `.public-site`.
 */
export function LandingPage(): ReactElement {
  // One component for both addresses, so moving between the languages updates the page in place.
  const lang = landingLangOfPath(useLocation().pathname) ?? 'he';

  // The app shell locks scrolling on `.dashboard` screens via `h-screen overflow-clip`,
  // and the base styles leave whatever the previous route set. Make sure a
  // full-page document scrolls normally when this route takes over.
  useEffect(() => {
    const { overflow } = document.body.style;
    document.body.style.overflow = 'auto';
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  // Arriving at a section (`/en#get-started`, from the login screen or a shared link): the page is
  // drawn after the document has loaded, when the browser's own jump to the anchor has already
  // found nothing. Once, on arrival: links inside the page are the browser's to follow.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) {
      document.getElementById(id)?.scrollIntoView();
    }
  }, []);

  // The one-time opening: the doors part, then anything the visitor does ends it early. The inline
  // script in `index.html` only adds the class on a fresh landing visit without reduced motion.
  useEffect(() => {
    const root = document.documentElement;
    if (!root.classList.contains('pub-intro')) {
      return;
    }
    let timer = 0;
    const onMove = (event: PointerEvent): void => {
      root.style.setProperty('--mx', ((event.clientX / window.innerWidth) * 2 - 1).toFixed(3));
      root.style.setProperty('--my', ((event.clientY / window.innerHeight) * 2 - 1).toFixed(3));
    };
    const finish = (): void => {
      root.classList.remove('pub-intro');
      root.style.removeProperty('--mx');
      root.style.removeProperty('--my');
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', finish);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('keydown', finish);
      window.removeEventListener('wheel', finish);
      window.removeEventListener('touchmove', finish);
    };
    timer = window.setTimeout(finish, 3100);
    window.addEventListener('pointerdown', finish, { once: true, passive: true });
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('keydown', finish, { once: true });
    window.addEventListener('wheel', finish, { once: true, passive: true });
    window.addEventListener('touchmove', finish, { once: true, passive: true });
    return finish;
  }, []);

  return (
    <LandingLangProvider lang={lang}>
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
      data-pub-tone="mist"
      className="public-site relative min-h-screen overflow-x-clip antialiased"
    >
      <div aria-hidden="true" className="pub-intro-curtain">
        <AccounterAbacus3D />
        <div className="pub-door pub-door--left" />
        <div className="pub-door pub-door--right" />
      </div>
      <a href="#main" className="pub-skip">
        {content.nav.skipToContent}
      </a>
      <LandingNav />
      <main id="main">
        <LandingHero />
        <LandingTicker />
        <LandingHowItWorks />
        <LandingCompliance />
        <LandingPayroll />
        <LandingFeatures />
        <LandingAgents />
        <LandingIntegrations />
        <LandingOpenSource />
        <LandingRoadmap />
        <LandingAccess />
        <LandingFaq />
      </main>
      <LandingFooter />
      <LandingBackToTop />
    </div>
  );
}
