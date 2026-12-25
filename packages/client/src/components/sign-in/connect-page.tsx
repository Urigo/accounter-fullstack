import { useCallback, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { ACCESS_LABELS } from '../../helpers/access-labels.js';
import { authErrorText } from '../../helpers/auth-error-text.js';
import { useAuthAttempt } from '../../hooks/use-auth-attempt.js';
import { t } from '../../i18n/index.js';
import {
  allowConnection,
  authErrorCode,
  denyConnection,
  fetchConnectionRequest,
  type ConnectionRequest,
} from '../../lib/auth-api.js';
import { onSignedInElsewhere, opensSignedIn } from '../../lib/cookie-session.js';
import { ROUTES } from '../../router/routes.js';
import { AccounterSpinner } from '../ui/accounter-spinner.js';
import { Alert, AlertDescription } from '../ui/alert.js';
import { Button } from '../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader } from '../ui/card.js';
import { Label } from '../ui/label.js';
import { Spinner } from '../ui/spinner.js';

/**
 * Where a person decides whether an AI assistant, or another app, may work in their books. The
 * server sends them here in the middle of connecting it, and both answers lead back to the app.
 *
 * An app can call itself anything, so what stands first is where its answer goes: the website or the
 * app that the person would be sent back to, or a program on this computer. Some websites have pages
 * of anybody's, so the page says which one it is too.
 */
export function ConnectPage(): ReactElement {
  const { uid = '' } = useParams<{ uid: string }>();
  const [request, setRequest] = useState<ConnectionRequest | null>(null);
  const { pending, error, attempt } = useAuthAttempt();
  const [answered, setAnswered] = useState<'allow' | 'deny' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const load = useCallback((): void => {
    setRequest(null);
    setFailure(null);
    fetchConnectionRequest(uid).then(setRequest, (reason: unknown) =>
      setFailure(authErrorCode(reason)),
    );
  }, [uid]);
  useEffect(() => {
    if (opensSignedIn) {
      load();
    }
  }, [load]);
  // Somebody else is signed in now, and it would be their books.
  useEffect(() => onSignedInElsewhere(load), [load]);

  if (!opensSignedIn) {
    return <Navigate to={ROUTES.LOGIN} state={{ returnTo: ROUTES.CONNECT(uid) }} replace />;
  }
  if (answered) {
    // Most apps take the page away now. One on this computer may leave it standing.
    return (
      <Frame title={answered === 'allow' ? t('Connected') : t('Not connected')}>
        <p>{t('Go back to the app. This tab can be closed.')}</p>
      </Frame>
    );
  }
  const refused = error ?? failure;
  if (refused === 'UNAUTHENTICATED' || refused === 'REAUTH_REQUIRED') {
    return <Navigate to={signInAgain(uid)} replace />;
  }
  if (refused === 'LINK_EXPIRED') {
    return (
      <Frame title={t('This request is over')}>
        <p>{t('It waited too long, or was already answered. Start again from the app.')}</p>
      </Frame>
    );
  }
  if (!request) {
    return (
      <Frame title={t('Connect an app')}>
        {failure ? (
          <>
            <p role="alert" className="text-destructive">
              {authErrorText(failure)}
            </p>
            <Button onClick={load}>{t('Try again')}</Button>
          </>
        ) : (
          <AccounterSpinner className="mx-auto" />
        )}
      </Frame>
    );
  }

  const answer = (choice: 'allow' | 'deny', send: () => Promise<string>): void =>
    void attempt(choice, async () => {
      const address = await send();
      setAnswered(choice);
      window.location.assign(address);
      return 'leaving';
    });

  return (
    <Decision
      uid={uid}
      request={request}
      pending={pending}
      error={error}
      onAllow={access =>
        answer('allow', () => allowConnection(uid, { access, accountId: request.account.id }))
      }
      onDeny={() => answer('deny', () => denyConnection(uid))}
    />
  );
}

const signInAgain = (uid: string): string =>
  `${ROUTES.LOGIN}?${new URLSearchParams({ reauth: '1', returnTo: ROUTES.CONNECT(uid) })}`;

function Frame({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardDescription>Accounter</CardDescription>
          <h1 className="text-balance break-words text-xl font-semibold">{title}</h1>
        </CardHeader>
        <CardContent className="space-y-6 text-sm">{children}</CardContent>
      </Card>
    </main>
  );
}

type Access = ConnectionRequest['access'];

function Decision({
  uid,
  request: { app, access: asked, account, businesses },
  pending,
  error,
  onAllow,
  onDeny,
}: {
  uid: string;
  request: ConnectionRequest;
  pending: string | null;
  error: string | null;
  onAllow: (access: Access) => void;
  onDeny: () => void;
}): ReactElement {
  const [access, setAccess] = useState<Access>(asked);
  const hasBooks = businesses.length > 0;

  return (
    <Frame
      title={
        app.address
          ? t('{app} wants to work in your books', { app: app.address })
          : t('A program on your computer wants to work in your books')
      }
    >
      {hasBooks ? (
        <p className="text-muted-foreground">
          {t('Allow it only if you have just started connecting it yourself.')}
        </p>
      ) : null}

      <dl className="space-y-4">
        {app.name ? (
          <Fact term={t('It calls itself')}>
            <bdi className="break-words">{app.name}</bdi>
          </Fact>
        ) : null}
        {app.page ? (
          <Fact term={t('Full address')}>
            <bdi className="break-all">{app.page}</bdi>
          </Fact>
        ) : null}
        <Fact term={t('Your account')}>
          <bdi className="break-words">{account.email ?? t('No email address')}</bdi>
          <Link className="ms-2 font-normal underline underline-offset-4" to={signInAgain(uid)}>
            {t('Use another one')}
          </Link>
        </Fact>
        {hasBooks ? (
          <>
            <Fact term={businesses.length === 1 ? t('Business') : t('Businesses')}>
              <ul>
                {businesses.map((name, index) => (
                  <li key={index}>
                    <bdi>{name}</bdi>
                  </li>
                ))}
              </ul>
            </Fact>
            <Fact term={t('What it may do')}>
              {asked === 'READ' ? (
                ACCESS_LABELS.READ
              ) : (
                <AccessChoice access={access} onChange={setAccess} />
              )}
            </Fact>
          </>
        ) : null}
      </dl>

      {hasBooks ? (
        <p className="text-muted-foreground">
          {t(
            'It keeps this access until you disconnect it on your account page, and can never do more than you can.',
          )}
        </p>
      ) : (
        <Alert>
          <AlertDescription>
            {t('This account has no workspace yet, so there is nothing to connect the app to.')}{' '}
            <Link className="underline underline-offset-4" to={ROUTES.WELCOME}>
              {t('See how to get one')}
            </Link>
          </AlertDescription>
        </Alert>
      )}

      {error ? (
        <p role="alert" className="text-destructive">
          {authErrorText(error)}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" disabled={!!pending} onClick={onDeny}>
          {pending === 'deny' ? <Spinner /> : null}
          {hasBooks ? t('Do not allow') : t('Go back to the app')}
        </Button>
        {hasBooks ? (
          <Button disabled={!!pending} onClick={() => onAllow(access)}>
            {pending === 'allow' ? <Spinner /> : null}
            {t('Allow')}
          </Button>
        ) : null}
      </div>
    </Frame>
  );
}

function Fact({ term, children }: { term: string; children: ReactNode }): ReactElement {
  return (
    <div className="space-y-1">
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

function AccessChoice({
  access,
  onChange,
}: {
  access: Access;
  onChange: (access: Access) => void;
}): ReactElement {
  return (
    <div role="radiogroup" aria-label={t('What it may do')} className="space-y-2 pt-1">
      {(['READ_WRITE', 'READ'] as const).map(value => (
        <Label key={value}>
          <input
            type="radio"
            name="access"
            className="size-4 accent-primary"
            checked={access === value}
            onChange={() => onChange(value)}
          />
          {ACCESS_LABELS[value]}
        </Label>
      ))}
    </div>
  );
}
