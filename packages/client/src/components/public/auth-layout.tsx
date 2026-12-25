import type { ReactElement, ReactNode } from 'react';
import { useTheme } from 'next-themes';
import { ArrowLeft, BookOpen, FileText, Landmark, Moon, Sun } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils.js';
import { language, setLanguage, t } from '../../i18n/index.js';
import { ROUTES } from '../../router/routes.js';
import { publicButtonClass } from './primitives.js';
import '../../styles/public.css';

/**
 * The shared frame of the sign-in and welcome screens: a white form column with the logo, language,
 * theme and a way back to the site, and a solid ink panel with the product promise. No decorative
 * widgets, gradients or glass.
 */
export function PublicAuthLayout({
  children,
  wide = false,
  className,
}: {
  children: ReactNode;
  wide?: boolean;
  className?: string;
}): ReactElement {
  const landingPath = language === 'he' ? ROUTES.HOME : ROUTES.HOME_EN;
  const otherLanguage = language === 'he' ? 'en' : 'he';
  const otherLanguageName = otherLanguage === 'he' ? 'עברית' : 'English';
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const themeLabel = isDark ? t('Switch to the light theme') : t('Switch to the dark theme');

  const flow = [
    { icon: Landmark, label: t('Transactions') },
    { icon: FileText, label: t('Documents') },
    { icon: BookOpen, label: t('Ledger') },
  ];

  return (
    <div
      dir={language === 'he' ? 'rtl' : 'ltr'}
      lang={language}
      data-pub-tone="paper"
      className={cn('public-site min-h-screen', className)}
    >
      <div className="grid min-h-screen lg:grid-cols-2">
        <div className="flex min-w-0 flex-col px-6 py-5 sm:px-10 lg:px-16 lg:py-7">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <Link to={landingPath} className="flex items-center gap-2.5 rounded-lg no-underline">
              <img
                src="/icons/accounter-logo.svg"
                alt=""
                className="size-7 dark:invert"
                width={28}
                height={28}
              />
              <span className="text-[1.0625rem] font-semibold tracking-[-0.02em] text-[var(--pub-fg)]">
                Accounter
              </span>
            </Link>

            <div className="flex items-center gap-1">
              <span className="hidden sm:inline-flex">
                <Link
                  to={landingPath}
                  className={publicButtonClass('ghost', 'pub-btn--sm pub-btn--compact')}
                >
                  <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
                  {t('Back to the site')}
                </Link>
              </span>
              <button
                type="button"
                lang={otherLanguage}
                aria-label={`${t('Language')}: ${otherLanguageName}`}
                title={t('Language')}
                className={publicButtonClass('ghost', 'pub-btn--sm pub-btn--compact')}
                onClick={() => setLanguage(otherLanguage)}
              >
                {otherLanguageName}
              </button>
              <button
                type="button"
                aria-label={themeLabel}
                title={themeLabel}
                className={publicButtonClass('ghost', 'pub-btn--icon')}
                onClick={() => setTheme(isDark ? 'light' : 'dark')}
              >
                <Sun className="dark:hidden" aria-hidden="true" />
                <Moon className="hidden dark:block" aria-hidden="true" />
              </button>
            </div>
          </header>

          <main
            className={cn(
              'mx-auto flex w-full flex-1 flex-col justify-center py-10 lg:py-14',
              wide ? 'max-w-2xl' : 'max-w-md',
            )}
          >
            {children}
          </main>
        </div>

        <aside
          aria-hidden="true"
          data-pub-tone="ink"
          className="hidden flex-col justify-between p-12 lg:flex xl:p-16"
        >
          <div>
            <p className="max-w-md text-4xl leading-[1.06] font-semibold tracking-[-0.035em] text-balance text-[var(--pub-fg)] xl:text-5xl">
              {t('Open-source accounting software for Israeli companies.')}
            </p>
            <span className="mt-8 block h-1 w-10 rounded-full bg-[var(--pub-accent)]" />
          </div>

          <ul className="max-w-md border-t border-[var(--pub-line)]">
            {flow.map(item => (
              <li
                key={item.label}
                className="flex items-center gap-4 border-b border-[var(--pub-line)] py-4"
              >
                <item.icon className="size-5 text-[var(--pub-accent-fg)]" aria-hidden="true" />
                <span className="text-lg font-medium text-[var(--pub-fg)]">{item.label}</span>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
