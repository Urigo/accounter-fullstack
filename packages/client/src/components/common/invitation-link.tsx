import type { ReactElement } from 'react';
import { Copy } from 'lucide-react';
import { t } from '../../i18n/index.js';
import { ROUTES } from '../../router/routes.js';
import { Button } from '../ui/button.js';
import { Input } from '../ui/input.js';

/** The link an invitee opens to accept: the same route the invitee screen is served on. */
export function invitationLinkFor(token: string, origin = window.location.origin): string {
  return `${origin}${ROUTES.ACCEPT_INVITATION(encodeURIComponent(token))}`;
}

/**
 * A new invitation's link, to copy and send. Accounter does not email invitations, and the server
 * keeps only a hash of the token, so this is the only time the link can be shown.
 */
export function InvitationLink({ token, email }: { token: string; email: string }): ReactElement {
  const link = invitationLinkFor(token);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">
        {t('Send this link to')} <strong>{email}</strong>.{' '}
        {t(
          'Accounter does not email it. The link is valid for 7 days and works only for someone signed in with that exact email address.',
        )}
      </p>
      <div className="flex gap-2">
        <Input
          readOnly
          value={link}
          aria-label={t('Invitation link')}
          onFocus={event => event.currentTarget.select()}
        />
        <Button
          type="button"
          variant="outline"
          onClick={() => void navigator.clipboard.writeText(link)}
        >
          <Copy className="size-4" />
          {t('Copy link')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t(
          'This is the only time the link is shown. To get a new one, revoke the invitation in the settings, under Invitations, and invite again.',
        )}
      </p>
    </div>
  );
}
