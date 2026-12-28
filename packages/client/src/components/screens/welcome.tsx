import { useEffect, useState, type ReactElement } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { useClaimInvitation } from '../../hooks/use-claim-invitation.js';
import { useLogout } from '../../hooks/use-logout.js';
import { useSession } from '../../hooks/use-session.js';
import { useViewer } from '../../hooks/use-viewer.js';
import { t } from '../../i18n/index.js';
import { ROUTES } from '../../router/routes.js';
import { AccounterSpinner } from '../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../ui/alert.js';
import { Button } from '../ui/button.js';
import { WorkspaceRequestSection, type WorkspaceRequestView } from './workspace-request.js';

/**
 * Terminal screen for an authenticated identity that cannot use the app yet.
 *
 * Accounter is invitation-only, so reaching this screen is expected for anyone
 * who signed up directly, whose invitation expired before they accepted, or who
 * was removed from their last business. It replaces what used to be an empty
 * dashboard buried under failing queries.
 *
 * When an invitation is waiting for the caller's verified email, this is also
 * where they accept it: the invitation link is no longer the only way in.
 *
 * Someone with no invitation at all is waiting for one, signed in another way than they
 * did before, or wants a workspace for a company of their own. The screen says what each
 * of them does next. The last one sends the request from here (`WorkspaceRequestSection`):
 * it is stored with the login they signed in with, shows as received, and its approval is
 * an invitation to that login, which then appears on this same screen.
 */
export function WelcomePage(): ReactElement {
  const { status } = useSession();
  // This route is public, so it can be opened without a session. Waiting for
  // Auth0 keeps an unauthenticated visitor from spending a request to learn
  // nothing, and keeps an authenticated one from asking before their token is
  // attached — which would answer "no workspace" for a perfectly good account.
  const { fetching, error, viewer, refreshViewer } = useViewer({
    pause: status !== 'signed-in',
  });
  const { fetching: claiming, claimInvitation } = useClaimInvitation();
  const handleLogout = useLogout();
  const navigate = useNavigate();
  // The request as the server stored it when it was sent from here, so "Request received" shows
  // without asking for `viewer` again. Checking again drops it: the server's answer is newer.
  const [sentRequest, setSentRequest] = useState<WorkspaceRequestView | null>(null);

  // Provisioning can complete out-of-band (an admin adds the membership), so
  // send an already-active viewer back to the app rather than stranding them.
  useEffect(() => {
    if (viewer?.status === 'ACTIVE') {
      navigate(ROUTES.APP_HOME, { replace: true });
    }
  }, [viewer?.status, navigate]);

  if (status === 'loading' || fetching) {
    return (
      <div className="flex items-center justify-center h-screen">
        <AccounterSpinner />
      </div>
    );
  }

  if (status === 'signed-out') {
    return <Navigate to={ROUTES.LOGIN} replace />;
  }

  // Provisioning state is unknown when the query fails, so say that rather than
  // asserting the user has no workspace — a network blip is not an entitlement.
  if (error) {
    return (
      <div className="flex items-center justify-center h-screen px-4">
        <div className="max-w-md space-y-6">
          <Alert variant="destructive">
            <AlertTitle>{t('Could not check your account')}</AlertTitle>
            <AlertDescription>
              {t(
                'We could not reach the server to see which businesses you belong to. Check your connection and try again.',
              )}
            </AlertDescription>
          </Alert>
          <div className="flex gap-2 justify-center">
            <Button onClick={() => window.location.reload()}>{t('Try again')}</Button>
            <Button variant="outline" onClick={handleLogout}>
              {t('Sign out')}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Invitations the server matched to the caller's verified email can be accepted right here.
  // It lists them only for a verified address, so an unverified invitee gets none.
  const pendingInvitations = viewer?.pendingInvitations ?? [];
  const canClaim = pendingInvitations.length > 0;
  // Otherwise, an open invitation for this address still decides the message: signing in alone
  // never links an account, the invitation link does. Without this, an invitee whose address is
  // not verified yet was told a verification email had been sent, which nothing had done.
  const hasPendingInvitation = !canClaim && viewer?.hasPendingInvitation === true;
  const isEmailUnverified = viewer?.status === 'EMAIL_UNVERIFIED';
  // Then no link to verify it was sent anywhere either.
  const hasNoEmail = isEmailUnverified && !viewer?.email;
  const hasNoInvitation = !canClaim && !hasPendingInvitation && !isEmailUnverified;
  const workspaceRequest: WorkspaceRequestView | null =
    sentRequest ?? viewer?.workspaceRequest ?? null;
  // An approved request is answered by an invitation to the business created for it.
  const approvedInvitation =
    workspaceRequest?.status === 'APPROVED'
      ? pendingInvitations.find(invitation => invitation.businessId === workspaceRequest.businessId)
      : undefined;

  const handleCheckAgain = () => {
    setSentRequest(null);
    refreshViewer();
  };

  const handleClaim = async (invitationId: string) => {
    const result = await claimInvitation(invitationId);
    if (result?.success) {
      // The membership now exists server-side, so the stale NO_WORKSPACE answer
      // must not outlive this navigation. Today OnboardingGuard re-queries on
      // mount anyway — the urql client is built without a cache exchange, so
      // nothing is served from cache — but that is a property of the client
      // setup, not of this flow, and a cache exchange would silently reintroduce
      // the bounce. Invalidating explicitly keeps the flow correct either way.
      refreshViewer();
      navigate(ROUTES.APP_HOME, { replace: true });
    }
  };

  const title = canClaim
    ? t("You've been invited")
    : hasPendingInvitation
      ? t('Open your invitation link')
      : hasNoEmail
        ? t('This login has no email address')
        : isEmailUnverified
          ? t('Verify your email')
          : t('No workspace yet');

  return (
    <div className="flex items-center justify-center min-h-screen px-4 py-10">
      <div className="text-center max-w-md space-y-6">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold">{title}</h1>
          {viewer?.email ? (
            <p className="text-sm text-muted-foreground">
              {t('Signed in as {email}', { email: viewer.email })}
            </p>
          ) : null}
        </div>

        {canClaim ? (
          <>
            {approvedInvitation && workspaceRequest ? (
              <p className="font-medium" data-testid="workspace-request-approved-invitation">
                {t('Your request for {company} was approved.', {
                  company: workspaceRequest.companyName,
                })}
              </p>
            ) : null}
            <p className="text-muted-foreground">
              {pendingInvitations.length === 1
                ? t('An invitation is waiting for your email address. Accept it to get started.')
                : t(
                    'These invitations are waiting for your email address. Accept one to get started.',
                  )}
            </p>
            <ul className="space-y-2">
              {pendingInvitations.map(invitation => (
                <li
                  key={invitation.id}
                  className="flex items-center justify-between gap-4 rounded-md border p-3 text-start"
                >
                  <div>
                    <p className="font-medium">
                      {invitation.businessName ?? t('Unnamed business')}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {t('as {role}', { role: invitation.roleId })}
                    </p>
                  </div>
                  <Button
                    onClick={() => void handleClaim(invitation.id)}
                    disabled={claiming}
                    className="shrink-0"
                  >
                    {t('Accept')}
                  </Button>
                </li>
              ))}
            </ul>
          </>
        ) : hasPendingInvitation ? (
          <p className="text-muted-foreground">
            {t(
              'There is an invitation waiting for this email address, but signing in does not accept it. Open the invitation link you were given and accept it there. If you cannot find the link, ask the person who invited you to send it again.',
            )}
          </p>
        ) : hasNoEmail ? (
          <p className="text-muted-foreground">
            {t(
              'Invitations and workspaces belong to an email address, and we do not know one for this login. Sign out, then sign in with your email address.',
            )}
          </p>
        ) : isEmailUnverified ? (
          <p className="text-muted-foreground">
            {t(
              'We sent a verification link to your email address. Open it, then reload this page to continue.',
            )}
          </p>
        ) : (
          <>
            <p className="text-muted-foreground">
              {t('Accounter is invitation-only. This login is not linked to a business yet.')}
            </p>
            <div className="space-y-3 text-start">
              <section className="space-y-2 rounded-md border p-4">
                <h2 className="font-medium">{t('Someone invited you')}</h2>
                <p className="text-sm text-muted-foreground">
                  {t(
                    'An invitation belongs to the email address it was sent to, and stays open for seven days. If it was sent to another address, sign out and sign in with that one. Otherwise ask the person who invited you to send a new one, then check again.',
                  )}
                </p>
              </section>
              <section className="space-y-2 rounded-md border p-4">
                <h2 className="font-medium">{t('You used Accounter before')}</h2>
                <p className="text-sm text-muted-foreground">
                  {t(
                    'Your account opens with the way you signed in then, such as Google or a password. Sign out and sign in that way.',
                  )}
                </p>
              </section>
              <section className="space-y-2 rounded-md border p-4">
                <h2 className="font-medium">{t('You want Accounter for your company')}</h2>
                <WorkspaceRequestSection
                  request={workspaceRequest}
                  email={viewer?.email}
                  onSent={setSentRequest}
                />
              </section>
            </div>
          </>
        )}

        <div className="flex gap-2 justify-center">
          <Button
            variant={canClaim || hasNoInvitation ? 'outline' : 'default'}
            onClick={handleCheckAgain}
          >
            {t('Check again')}
          </Button>
          <Button variant="outline" onClick={handleLogout}>
            {t('Sign out')}
          </Button>
        </div>
      </div>
    </div>
  );
}
