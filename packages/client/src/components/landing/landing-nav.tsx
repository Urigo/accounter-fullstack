import type { ReactElement } from 'react';
import { cn } from '@/lib/utils.js';
import { useLogin } from '../../hooks/use-login.js';
import { REQUEST_ACCESS_URL, type LandingLang } from './landing-content.js';
import { useLandingContent } from './landing-i18n.js';
import { buttonClass, ButtonLink } from './landing-ui.js';

const LANG_OPTIONS: { value: LandingLang; label: string }[] = [
  { value: 'he', label: 'עברית' },
  { value: 'en', label: 'EN' },
];

export function LandingNav(): ReactElement {
  const login = useLogin();
  const { lang, setLang, content } = useLandingContent();

  return (
    <header className="sticky top-0 z-30 border-b border-hc-line bg-hc-canvas/85 backdrop-blur-sm">
      <nav
        aria-label="Main"
        className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6"
      >
        <a href="#top" className="hc-focus flex items-center gap-2 rounded-hc-sm">
          <img src="/icons/accounter-logo.svg" alt="" className="size-6" />
          <span className="font-hc-serif text-xl text-hc-fg">Accounter</span>
        </a>

        <ul className="hidden items-center gap-6 lg:flex">
          {content.nav.sections.map(section => (
            <li key={section.id}>
              <a
                href={`#${section.id}`}
                className="hc-control hc-focus rounded-hc-sm text-hc-fg-2 transition-colors hover:text-hc-fg"
              >
                {section.label}
              </a>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-1 sm:gap-2">
          {/* Honeycomb's SegmentedControl: a track, with the chosen option raised out of it. */}
          <div
            role="group"
            aria-label="Language"
            className="flex rounded-hc-md bg-hc-neutral p-0.5"
          >
            {LANG_OPTIONS.map(option => (
              <button
                key={option.value}
                type="button"
                aria-pressed={lang === option.value}
                onClick={() => setLang(option.value)}
                className={cn(
                  'hc-label hc-focus h-6 cursor-pointer rounded-hc-sm px-2 transition-colors',
                  lang === option.value
                    ? 'bg-hc-raised text-hc-fg shadow-hc-card'
                    : 'text-hc-fg-2 hover:text-hc-fg',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          {/*
            Straight to Auth0, not to /login. An existing user arriving on a new
            device already knows who they are; the login screen would only be a
            page with one button on it.
          */}
          <button type="button" className={buttonClass('ghost')} onClick={() => void login()}>
            {content.nav.login}
          </button>
          <ButtonLink href={REQUEST_ACCESS_URL} className="hidden sm:inline-flex">
            {content.nav.requestAccess}
          </ButtonLink>
        </div>
      </nav>
    </header>
  );
}
