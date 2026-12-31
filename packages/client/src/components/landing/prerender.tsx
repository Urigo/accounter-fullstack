import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import { LandingPage } from './index.js';
import { publicPath, type PublicPage } from './landing-seo.js';
import { TopicPage } from './topic-page.js';

/** A public page as HTML. Only the build runs this (`prerender-landing.ts`), never the app. */
export function renderPublicPage(page: PublicPage): string {
  return renderToStaticMarkup(
    <StaticRouter location={publicPath(page)}>
      {page.topic ? <TopicPage /> : <LandingPage />}
    </StaticRouter>,
  );
}
