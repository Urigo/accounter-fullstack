import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  type ReactElement,
  type ReactNode,
} from 'react';
import { CONTENT, type LandingContent } from './landing-content.js';
import { LANDING_PATHS, LANDING_SEO, SITE_URL, type LandingLang } from './landing-seo.js';

/**
 * The landing page's language. It comes from the address: Hebrew at `/`, English at `/en`, so each
 * language is a page a search engine can find and a link can point at. Nothing is kept in the
 * browser. It is separate from the app's own interface language (`src/i18n`), which a person picks
 * after signing in.
 */

type LandingLangContextValue = {
  lang: LandingLang;
  content: LandingContent;
};

const LandingLangContext = createContext<LandingLangContextValue | null>(null);

/**
 * The document's own language, title, description and address, for as long as the landing page is
 * shown.
 *
 * The served HTML already says these for the language of its address (`landing-head.ts`). This
 * keeps them right when the visitor moves between the two languages without a page load, and puts
 * the app's values back when the page is left.
 */
function useLandingDocument(lang: LandingLang): void {
  useEffect(() => {
    const root = document.documentElement;
    const before = { lang: root.lang, dir: root.dir };
    const seo = LANDING_SEO[lang];
    root.lang = lang;
    root.dir = seo.dir;
    // The route owns the title (`ownsDocumentTitle`), so nothing else writes it while this shows.
    document.title = seo.title;
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const descriptionBefore = description?.content;
    if (description) {
      description.content = seo.description;
    }
    // Absent on a page that was opened at one of the app's addresses: there it was taken away.
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical) {
      canonical.href = SITE_URL + LANDING_PATHS[lang];
    }
    return (): void => {
      root.lang = before.lang;
      root.dir = before.dir;
      if (description && descriptionBefore !== undefined) {
        description.content = descriptionBefore;
      }
    };
  }, [lang]);
}

export function LandingLangProvider({
  lang,
  children,
}: {
  lang: LandingLang;
  children: ReactNode;
}): ReactElement {
  useLandingDocument(lang);
  const value = useMemo(() => ({ lang, content: CONTENT[lang] }), [lang]);
  return <LandingLangContext.Provider value={value}>{children}</LandingLangContext.Provider>;
}

export function useLandingContent(): LandingLangContextValue {
  const value = useContext(LandingLangContext);
  if (!value) {
    throw new Error('useLandingContent must be used within LandingLangProvider');
  }
  return value;
}
