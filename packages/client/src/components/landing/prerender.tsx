import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import { LandingPage } from './index.js';
import { LANDING_PATHS, type LandingLang } from './landing-seo.js';

/** The landing page as HTML. Only the build runs this (`prerender-landing.ts`), never the app. */
export function renderLandingPage(lang: LandingLang): string {
  return renderToStaticMarkup(
    <StaticRouter location={LANDING_PATHS[lang]}>
      <LandingPage />
    </StaticRouter>,
  );
}
