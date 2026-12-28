import { useEffect, useState, type ReactElement } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { useAuth0 } from '@auth0/auth0-react';
import { useClaimInvitation } from '../../hooks/use-claim-invitation.js';
import { useLogout } from '../../hooks/use-logout.js';
import { useViewer } from '../../hooks/use-viewer.js';
import { t } from '../../i18n/index.js';
import { ROUTES } from '../../router/routes.js';
import { PublicAuthLayout } from '../public/auth-layout.js';
import { PublicButton } from '../public/primitives.js';
import { AccounterSpinner } from '../ui/accounter-spinner.js';
import { Alert, AlertDescription } from '../ui/alert.js';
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
 * Someone with no invitation at all is either waiting for one or wants a workspace
 * for a company of their own. The screen says what each of them does next. The second
 * sends the request from here (`WorkspaceRequestSection`): it is stored with the login
 * they signed in with, shows as received, and its approval is an invitation to that
 * login, which then appears on this same screen.
 */
export function WelcomePage(): ReactElement {
  const { isAuthenticated, isLoading } = useAuth0();
  // This route is public, so it can be opened without a session. Waiting for
  // Auth0 keeps an unauthenticated visitor from spending a request to learn
  // nothing, and keeps an authenticated one from asking before their token is
  // attached — which would answer "no workspace" for a perfectly good account.
  const { fetching, error, viewer, refreshViewer } = useViewer({
    pause: isLoading || !isAuthenticated,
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

  if (isLoading || fetching) {
    return (
      <PublicAuthLayout>
        <div className="flex min-h-[36vh] items-center justify-center">
          <AccounterSpinner className="size-16 text-[var(--pub-accent-fg)]" />
        </div>
      </PublicAuthLayout>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to={ROUTES.LOGIN} replace />;
  }

  // Provisioning state is unknown when the query fails, so say that rather than
  // asserting the user has no workspace — a network blip is not an entitlement.
  if (error) {
    return (
      <PublicAuthLayout>
        <div className="flex flex-col gap-6">
          <h1 className="pub-h2 text-[var(--pub-fg)]">{t('Could not check your account')}</h1>
          <Alert
            variant="destructive"
            className="rounded-[22px] border-[var(--pub-danger)] bg-[var(--pub-card)] px-5 py-4 text-[var(--pub-danger)]"
          >
            <AlertDescription className="text-sm leading-relaxed text-[var(--pub-danger)]">
              {t(
                'We could not reach the server to see which businesses you belong to. Check your connection and try again.',
              )}
            </AlertDescription>
          </Alert>
          <div className="flex flex-wrap gap-3">
            <PublicButton onClick={() => window.location.reload()}>{t('Try again')}</PublicButton>
            <PublicButton variant="secondary" onClick={handleLogout}>
              {t('Sign out')}
            </PublicButton>
          </div>
        </div>
      </PublicAuthLayout>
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
      : isEmailUnverified
        ? t('Verify your email')
        : t('No workspace yet');

  return (
    <PublicAuthLayout wide>
      <div className="flex flex-col gap-8">
        <header className="flex flex-col gap-3">
          <h1 className="pub-h2 text-[var(--pub-fg)]">{title}</h1>
          {viewer?.email ? (
            <p className="pub-small text-[var(--pub-fg-3)]">
              {t('Signed in as {email}', { email: viewer.email })}
            </p>
          ) : null}
        </header>

        {canClaim ? (
          <>
            {approvedInvitation && workspaceRequest ? (
              <p
                className="rounded-[12px] border border-[var(--pub-line-strong)] bg-[var(--pub-card)] px-4 py-3 text-sm font-semibold text-[var(--pub-fg)]"
                data-testid="workspace-request-approved-invitation"
              >
                {t('Your request for {company} was approved.', {
                  company: workspaceRequest.companyName,
                })}
              </p>
            ) : null}
            <p className="pub-body text-[var(--pub-fg-2)]">
              {pendingInvitations.length === 1
                ? t('An invitation is waiting for your email address. Accept it to get started.')
                : t(
                    'These invitations are waiting for your email address. Accept one to get started.',
                  )}
            </p>
            <ul className="flex flex-col gap-3">
              {pendingInvitations.map(invitation => (
                <li
                  key={invitation.id}
                  className="pub-card flex items-center justify-between gap-4 p-4 text-start sm:p-5"
                >
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-[var(--pub-fg)]">
                      {invitation.businessName ?? t('Unnamed business')}
                    </p>
                    <p className="pub-small mt-0.5 text-[var(--pub-fg-2)]">
                      {t('as {role}', { role: invitation.roleId })}
                    </p>
                  </div>
                  <PublicButton
                    onClick={() => void handleClaim(invitation.id)}
                    disabled={claiming}
                    className="shrink-0"
                  >
                    {t('Accept')}
                  </PublicButton>
                </li>
              ))}
            </ul>
          </>
        ) : hasPendingInvitation ? (
          <p className="pub-body text-[var(--pub-fg-2)]">
            {t(
              'There is an invitation waiting for this email address, but signing in does not accept it. Open the invitation link you were given and accept it there. If you cannot find the link, ask the person who invited you to send it again.',
            )}
          </p>
        ) : isEmailUnverified ? (
          <p className="pub-body text-[var(--pub-fg-2)]">
            {t(
              'We sent a verification link to your email address. Open it, then reload this page to continue.',
            )}
          </p>
        ) : (
          <>
            <p className="pub-body text-[var(--pub-fg-2)]">
              {t('Accounter is invitation-only. This login is not linked to a business yet.')}
            </p>
            <div className="flex flex-col gap-4 text-start">
              <section className="pub-card p-5 sm:p-6">
                <h2 className="text-base font-semibold text-[var(--pub-fg)]">
                  {t('Someone invited you')}
                </h2>
                <p className="pub-small mt-2 text-[var(--pub-fg-2)]">
                  {t(
                    'An invitation belongs to the email address it was sent to, and stays open for seven days. If it was sent to another address, sign out and sign in with that one. Otherwise ask the person who invited you to send a new one, then check again.',
                  )}
                </p>
              </section>
              <section className="pub-card p-5 sm:p-6">
                <h2 className="text-base font-semibold text-[var(--pub-fg)]">
                  {t('You want Accounter for your company')}
                </h2>
                <div className="mt-4">
                  <WorkspaceRequestSection
                    request={workspaceRequest}
                    email={viewer?.email}
                    onSent={setSentRequest}
                  />
                </div>
              </section>
            </div>
          </>
        )}

        <div className="flex flex-wrap gap-3 border-t border-[var(--pub-line)] pt-6">
          <PublicButton
            variant={canClaim || hasNoInvitation ? 'secondary' : 'primary'}
            onClick={handleCheckAgain}
          >
            {t('Check again')}
          </PublicButton>
          <PublicButton variant="secondary" onClick={handleLogout}>
            {t('Sign out')}
          </PublicButton>
        </div>
      </div>
    </PublicAuthLayout>
  );
}
