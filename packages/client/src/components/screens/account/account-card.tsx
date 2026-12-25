import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router';
import { authErrorText } from '../../../helpers/auth-error-text.js';
import { numericDateLocale, t } from '../../../i18n/index.js';
import { ROUTES } from '../../../router/routes.js';
import { Alert, AlertDescription } from '../../ui/alert.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';

/** A part of the account page. */
export function AccountCard({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description: string;
  /** Stands beside the title. */
  action?: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="flex-1 basis-64 space-y-1.5">
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        {action}
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}

/** One of the things a card lists: what it is, what is known about it, and what can be done. */
export function AccountRow({
  icon,
  title,
  mark,
  facts,
  children,
}: {
  icon?: ReactNode;
  title: ReactNode;
  /** Stands beside the title. */
  mark?: ReactNode;
  facts: ReadonlyArray<ReactNode>;
  children?: ReactNode;
}): ReactElement {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <div className="flex min-w-0 flex-1 basis-64 items-start gap-3">
        {icon ? <span className="mt-0.5 text-muted-foreground [&>svg]:size-5">{icon}</span> : null}
        <div className="min-w-0 space-y-1">
          <p className="flex flex-wrap items-center gap-2 font-medium wrap-anywhere">
            {/* In a box of its own, a long address would align by its own direction, not the page's. */}
            <span>{title}</span>
            {mark}
          </p>
          <p className="flex flex-wrap gap-x-4 text-sm text-muted-foreground">
            {facts.map((fact, index) => (fact ? <span key={index}>{fact}</span> : null))}
          </p>
        </div>
      </div>
      {children ? <div className="flex gap-2">{children}</div> : null}
    </li>
  );
}

export function AccountList({ children }: { children: ReactNode }): ReactElement {
  return <ul className="divide-y">{children}</ul>;
}

const SIGN_IN_AGAIN = `${ROUTES.LOGIN}?${new URLSearchParams({ reauth: '1', returnTo: ROUTES.ACCOUNT })}`;

/** Why something was refused, by the server's code, with the way on where there is one. */
export function Refusal({ code }: { code: string | null }): ReactElement | null {
  if (!code) {
    return null;
  }
  return (
    <Alert variant="destructive">
      <AlertDescription>
        {authErrorText(code)}{' '}
        {code === 'REAUTH_REQUIRED' ? (
          <Link to={SIGN_IN_AGAIN} className="font-medium underline underline-offset-4">
            {t('Sign in again')}
          </Link>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

export const showDay = (time: string): string =>
  new Date(time).toLocaleDateString(numericDateLocale);

export const showTime = (time: string): string =>
  new Date(time).toLocaleString(numericDateLocale, { dateStyle: 'short', timeStyle: 'short' });

export const showLastUse = (time: string | null | undefined): string =>
  time ? t('Last used {date}', { date: showDay(time) }) : t('Never used');
