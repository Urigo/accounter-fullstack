import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router';
import { language, t } from '../../i18n/index.js';
import { ROUTES } from '../../router/routes.js';
import { LANDING_ACCESS_ANCHOR } from '../landing/landing-anchors.js';

/**
 * A screen of signing in: one narrow column with what there is to do, and beside it, where there is
 * room, the Guild's sign.
 */
export function SignInFrame({
  title,
  description,
  error,
  children,
}: {
  title: string;
  description?: ReactNode;
  /** Why the last attempt failed. */
  error?: string | null;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="flex items-center justify-center px-4 py-10">
        <div className="w-80 space-y-8">
          <div className="grid gap-2 text-center">
            <h1 className="text-3xl font-bold">Accounter</h1>
            <h2 className="text-balance text-3xl font-bold">{title}</h2>
            {description ? (
              <p className="text-balance text-muted-foreground">{description}</p>
            ) : null}
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </div>
          {children}
        </div>
      </div>

      <div className="hidden items-center justify-center rounded-s-3xl bg-muted lg:flex">
        <img
          src="/icons/guild-logo.svg"
          alt={t('Guild logo')}
          // The file is white: inverted to dark on the light panel, left white in the dark theme.
          className="size-25 object-cover invert dark:invert-0"
        />
      </div>
    </div>
  );
}

/** What someone who has no login yet is told, under the ways to sign in. */
export function NewcomerNote({ children }: { children: ReactNode }): ReactElement {
  return (
    <div className="space-y-3 border-t pt-6 text-center text-sm text-muted-foreground">
      {children}
      <Link
        to={`${language === 'he' ? ROUTES.HOME : ROUTES.HOME_EN}#${LANDING_ACCESS_ANCHOR}`}
        className="inline-block font-medium text-foreground underline underline-offset-4"
      >
        {t('See how to get access')}
      </Link>
    </div>
  );
}
