import { useEffect, useState, type ReactElement } from 'react';
import { useTheme } from 'next-themes';
import { Languages, LogIn, Menu, Moon, Sun, X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { Link } from 'react-router';
import { useLogin } from '../../hooks/use-login.js';
import { AccounterMark } from '../public/accounter-mark.js';
import { publicButtonClass, PublicLinkButton } from '../public/primitives.js';
import { useLandingContent } from './landing-i18n.js';
import { LANDING_PATHS, type LandingLang } from './landing-seo.js';

const OTHER_LANG: Record<LandingLang, LandingLang> = { he: 'en', en: 'he' };

export function LandingNav(): ReactElement {
  const login = useLogin();
  const { lang, content } = useLandingContent();
  const otherLang = OTHER_LANG[lang];
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = (): void => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return (): void => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header
      className={`sticky top-0 z-50 border-b border-[var(--pub-line)] bg-[var(--pub-bg)] transition-shadow duration-300 ${
        scrolled ? 'shadow-[0_1px_0_var(--pub-line),0_10px_28px_rgb(10_13_18/0.06)]' : 'shadow-none'
      }`}
    >
      <nav
        aria-label={content.nav.label}
        className="pub-container flex h-16 items-center justify-between gap-4"
      >
        <a href="#top" className="pub-brand flex items-center gap-2.5 rounded-lg no-underline">
          <AccounterMark className="size-7 dark:invert" />
          <span className="text-[1.0625rem] font-semibold tracking-[-0.02em] text-[var(--pub-fg)]">
            Accounter
          </span>
        </a>

        <ul className="hidden items-center gap-1 lg:flex">
          {content.nav.sections.map(section => (
            <li key={section.id}>
              <a href={`#${section.id}`} className="pub-nav-link">
                {section.label}
              </a>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-1">
          {/* A link, not a switch: each language is a page of its own, with its own address. */}
          <span className="hidden md:inline-flex">
            <Link
              to={LANDING_PATHS[otherLang]}
              lang={otherLang}
              hrefLang={otherLang}
              aria-label={content.nav.switchLanguage}
              title={content.nav.otherLanguage}
              className={publicButtonClass('ghost', 'pub-btn--icon')}
            >
              <Languages className="size-5" aria-hidden="true" />
            </Link>
          </span>
          <ThemeSwitch />
          {/* Straight to Auth0, not to /login. On a phone the menu's Log in stands in for this one. */}
          <span className="hidden md:inline-flex">
            <button
              type="button"
              aria-label={content.nav.login}
              title={content.nav.login}
              className={publicButtonClass('ghost', 'pub-btn--icon')}
              onClick={() => void login()}
            >
              <LogIn className="size-5 rtl:-scale-x-100" aria-hidden="true" />
            </button>
          </span>
          <span className="ms-1 hidden sm:inline-flex">
            <PublicLinkButton href="#get-started" className="pub-btn--sm">
              {content.nav.requestAccess}
            </PublicLinkButton>
          </span>
          <MobileMenu lang={lang} onLogin={() => void login()} />
        </div>
      </nav>
    </header>
  );
}

/**
 * Light or dark, in one press. It is the app's own theme, so the choice made here is the one the
 * visitor finds after signing in.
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
      className={publicButtonClass('ghost', 'pub-btn--icon')}
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
    >
      <Sun className="dark:hidden" aria-hidden="true" />
      <Moon className="hidden dark:block" aria-hidden="true" />
    </button>
  );
}

function MobileMenu({ lang, onLogin }: { lang: LandingLang; onLogin: () => void }): ReactElement {
  const { content } = useLandingContent();
  const [open, setOpen] = useState(false);
  const otherLang = OTHER_LANG[lang];
  const close = (): void => setOpen(false);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={content.nav.openMenu}
          className="inline-flex size-11 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-[var(--pub-fg-2)] transition-colors hover:bg-[var(--pub-ghost-hover)] hover:text-[var(--pub-fg)] lg:hidden"
        >
          <Menu className="size-5" aria-hidden="true" />
        </button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className="fixed inset-0 z-[80]"
          style={{ backgroundColor: 'rgb(8 10 14 / 0.4)' }}
        />
        <DialogPrimitive.Content className="fixed inset-0 z-[81]">
          <div
            data-pub-tone="paper"
            dir={content.dir}
            lang={lang}
            className="public-site pub-sheet flex h-full flex-col overflow-y-auto px-5 py-4 sm:px-8"
          >
            <DialogPrimitive.Title className="sr-only">
              {content.nav.menuTitle}
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">
              {content.nav.label}
            </DialogPrimitive.Description>

            <div className="flex items-center justify-between gap-3">
              <a
                href="#top"
                onClick={close}
                className="pub-brand flex min-h-11 items-center gap-2.5 rounded-lg no-underline"
              >
                <AccounterMark className="size-7 dark:invert" />
                <span className="text-[1.0625rem] font-semibold tracking-[-0.02em] text-[var(--pub-fg)]">
                  Accounter
                </span>
              </a>
              <DialogPrimitive.Close asChild>
                <button
                  type="button"
                  aria-label={content.nav.closeMenu}
                  className="inline-flex size-11 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-[var(--pub-fg)] transition-colors hover:bg-[var(--pub-ghost-hover)]"
                >
                  <X className="size-5" aria-hidden="true" />
                </button>
              </DialogPrimitive.Close>
            </div>

            <nav aria-label={content.nav.label} className="mt-8 flex flex-1 flex-col">
              <ul className="flex flex-col border-t border-[var(--pub-line)]">
                {content.nav.sections.map(section => (
                  <li key={section.id} className="border-b border-[var(--pub-line)]">
                    <a
                      href={`#${section.id}`}
                      onClick={close}
                      className="flex min-h-14 items-center py-3 text-2xl font-semibold tracking-[-0.02em] text-[var(--pub-fg)] no-underline"
                    >
                      {section.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>

            <div className="mt-8 flex items-center gap-3 pb-4">
              <Link
                to={LANDING_PATHS[otherLang]}
                lang={otherLang}
                hrefLang={otherLang}
                aria-label={content.nav.switchLanguage}
                title={content.nav.otherLanguage}
                onClick={close}
                className={publicButtonClass('secondary', 'pub-btn--icon')}
              >
                <Languages className="size-5" aria-hidden="true" />
              </Link>
              <button
                type="button"
                aria-label={content.nav.login}
                title={content.nav.login}
                className={publicButtonClass('secondary', 'pub-btn--icon')}
                onClick={() => {
                  close();
                  onLogin();
                }}
              >
                <LogIn className="size-5 rtl:-scale-x-100" aria-hidden="true" />
              </button>
              <a
                href="#get-started"
                onClick={close}
                className={publicButtonClass('primary', 'flex-1')}
              >
                {content.nav.requestAccess}
              </a>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
