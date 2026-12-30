/**
 * The addresses of the pages anyone can read without signing in.
 *
 * It imports nothing and holds no text: the router reads it, so it is part of the first download.
 *
 * The two languages have an address each: Hebrew at `/`, English at `/en`. The topic pages, one per
 * tax filing, follow the same rule: `/pcn874` and `/en/pcn874`.
 */

export type LandingLang = 'en' | 'he';

/** The path of each language's page. */
export const LANDING_PATHS: Record<LandingLang, string> = { he: '/', en: '/en' };

/** The page's language, from the path it was opened at. */
export function landingLangOfPath(pathname: string): LandingLang | null {
  const page = publicPageOfPath(pathname);
  return page && !page.topic ? page.lang : null;
}

/**
 * The topic pages: each explains one filing and says what Accounter does for it. Their text is in
 * `topic-content.ts`; what is here is what the other pages need to link to them.
 */
export const TOPIC_IDS = ['pcn874', 'uniform-file', 'form-1214'] as const;
export type TopicId = (typeof TOPIC_IDS)[number];

/** A page anyone can read without signing in: the landing page, or one topic's, in one language. */
export type PublicPage = { lang: LandingLang; topic: TopicId | null };

export function publicPath({ lang, topic }: PublicPage): string {
  const home = LANDING_PATHS[lang];
  return topic ? `${home === '/' ? '' : home}/${topic}` : home;
}

/** Every public page, the landing page first. */
export const PUBLIC_PAGES: readonly PublicPage[] = [null, ...TOPIC_IDS].flatMap(topic =>
  (['he', 'en'] as const).map(lang => ({ lang, topic })),
);

/** The public page at an address, a trailing slash ignored. */
export function publicPageOfPath(pathname: string): PublicPage | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  return PUBLIC_PAGES.find(page => publicPath(page) === path) ?? null;
}
