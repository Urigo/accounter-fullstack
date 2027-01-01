import { useEffect, type ReactElement } from 'react';
import { Link, useParams } from 'react-router';
import { t } from '../../i18n/index.js';
import { apiUrl } from '../../lib/auth-api.js';
import { ROUTES } from '../../router/routes.js';
import { SignInFrame } from '../sign-in/sign-in-frame.js';
import { Button } from '../ui/button.js';

/**
 * Leads on to a file, which the API opens. Somebody who opens one while signed out is sent to sign
 * in, and signing in only ever leads back to an address of this app: this one.
 *
 * The page stays when the file is of a kind that the browser downloads instead of showing it.
 */
export function OpenFilePage(): ReactElement {
  const { fileId = '' } = useParams();
  const address = apiUrl(`/files/${encodeURIComponent(fileId)}`).href;

  useEffect(() => window.location.replace(address), [address]);

  return (
    <SignInFrame title={t('Opening your file')}>
      <Button variant="outline" className="w-full" asChild>
        <a href={address}>{t('Open it again')}</a>
      </Button>
      <Button variant="link" className="w-full" asChild>
        <Link to={ROUTES.APP_HOME}>{t('Go to Accounter')}</Link>
      </Button>
    </SignInFrame>
  );
}
