import { useEffect, type ReactElement } from 'react';
import { Link, Navigate } from 'react-router';
import { useSession } from '../../hooks/use-session.js';
import { useSessionViewer } from '../../hooks/use-viewer.js';
import { t } from '../../i18n/index.js';
import { ROUTES } from '../../router/routes.js';
import { Button } from '../ui/button.js';
import { SignInFrame } from './sign-in-frame.js';

/**
 * The end of a sign-in made in a tab of its own, for a page that waits behind the "Session expired"
 * dialog in another. That page carries on by itself once the server has answered this one.
 */
export function SignedInPage(): ReactElement {
  const { status } = useSession();
  const { viewer } = useSessionViewer();

  useEffect(() => {
    if (viewer) {
      // Works in a tab the dialog opened. A browser keeps one opened from an email.
      window.close();
    }
  }, [viewer]);

  if (status === 'signed-out') {
    return <Navigate to={ROUTES.LOGIN} replace />;
  }

  return (
    <SignInFrame
      title={t('You are signed in')}
      description={t('Go back to the tab you were working in. This one can be closed.')}
    >
      <Button variant="outline" className="w-full" asChild>
        <Link to={ROUTES.APP_HOME}>{t('Open Accounter here')}</Link>
      </Button>
    </SignInFrame>
  );
}
