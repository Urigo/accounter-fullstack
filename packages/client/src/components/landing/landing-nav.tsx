import type { ReactElement } from 'react';
import { useTheme } from 'next-themes';
import { Moon, Sun } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils.js';
import { useLogin } from '../../hooks/use-login.js';
import { LANDING_ACCESS_ANCHOR } from './landing-anchors.js';
import { useLandingContent } from './landing-i18n.js';
import { LANDING_PATHS, publicPath, type LandingLang } from './landing-seo.js';
import { buttonClass, ButtonLink } from './landing-ui.js';

const OTHER_LANG: Record<LandingLang, LandingLang> = { he: 'en', en: 'he' };

export function LandingNav(): ReactElement {
  const login = useLogin();
  const { lang, topic, content } = useLandingContent();
  const otherLang = OTHER_LANG[lang];
  // The sections are on the landing page: from a topic page, a link to one is a link to there.
  const home = topic ? LANDING_PATHS[lang] : '';

  return (
    <header className="sticky top-0 z-30 border-b border-hc-line bg-hc-canvas/85 backdrop-blur-sm">
      <nav
        aria-label="Main"
        className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6"
      >
        <a href={home || '#top'} className="hc-focus flex items-center gap-2 rounded-hc-sm">
          <img src="/icons/accounter-logo.svg" alt="" className="size-6 dark:invert" />
          <span className="font-hc-serif text-xl text-hc-fg">Accounter</span>
        </a>

        <ul className="hidden items-center gap-6 lg:flex">
          {content.nav.sections.map(section => (
            <li key={section.id}>
              <a
                href={`${home}#${section.id}`}
                className="hc-control hc-focus rounded-hc-sm text-hc-fg-2 transition-colors hover:text-hc-fg"
              >
                {section.label}
              </a>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-1">
          {/* A link, not a switch: each language is a page of its own, with its own address. */}
          <Link
            to={publicPath({ lang: otherLang, topic })}
            lang={otherLang}
            hrefLang={otherLang}
            className={buttonClass('ghost')}
          >
            {content.nav.otherLanguage}
          </Link>
          <ThemeSwitch />
          {/* On a phone the hero's own Log in link stands in for this one. */}
          <button
            type="button"
            className={cn(buttonClass('ghost'), 'hidden sm:inline-flex')}
            onClick={() => void login()}
          >
            {content.nav.login}
          </button>
          <ButtonLink href={`${home}#${LANDING_ACCESS_ANCHOR}`} className="ms-1">
            {content.nav.requestAccess}
          </ButtonLink>
        </div>
      </nav>
    </header>
  );
}

/**
 * Light or dark, in one press. It is the app's own theme (`ThemeProvider`, kept in this browser),
 * so the choice made here is the one the visitor finds after signing in. The app's header offers
 * "system" too; a visitor who never chose gets light, as there.
 */
function ThemeSwitch(): ReactElement {
  const { resolvedTheme, setTheme } = useTheme();
  const { content } = useLandingContent();
  const isDark = resolvedTheme === 'dark';
  const label = isDark ? content.nav.themeToLight : content.nav.themeToDark;

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(buttonClass('ghost'), 'w-8.5 px-0')}
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
    >
      <Sun className="dark:hidden" aria-hidden="true" />
      <Moon className="hidden dark:block" aria-hidden="true" />
    </button>
  );
}
