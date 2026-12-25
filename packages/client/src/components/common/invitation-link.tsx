import type { ReactElement } from 'react';
import { t } from '../../i18n/index.js';
import { ROUTES } from '../../router/routes.js';
import { CopyField } from './copy-field.js';

/** The link an invitee opens to accept: the same route the invitee screen is served on. */
export function invitationLinkFor(token: string, origin = window.location.origin): string {
  return `${origin}${ROUTES.ACCEPT_INVITATION(encodeURIComponent(token))}`;
}

/**
 * A new invitation's link, to copy and send where the server did not email it. The server keeps
 * only a hash of the token, so this is the only time the link can be shown.
 */
export function InvitationLink({
  token,
  email,
  isEmailed,
  note = t(
    'This is the only time the link is shown. To get a new one, revoke the invitation in the settings, under Invitations, and invite again.',
  ),
}: {
  token: string;
  email: string;
  isEmailed: boolean;
  note?: string;
}): ReactElement {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">
        {isEmailed
          ? t('We emailed the invitation to {email}. You can also send them this link yourself.', {
              email,
            })
          : t('The invitation was not emailed: send this link to {email} yourself.', {
              email,
            })}{' '}
        {t(
          'It is valid for 7 days and works only for someone signed in with that exact email address.',
        )}
      </p>
      <CopyField
        value={invitationLinkFor(token)}
        label={t('Invitation link')}
        copyLabel={t('Copy link')}
      />
      <p className="text-xs text-muted-foreground">{note}</p>
    </div>
  );
}
