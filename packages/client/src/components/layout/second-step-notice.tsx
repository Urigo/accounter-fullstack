import type { ReactElement } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Link } from 'react-router';
import { useSessionViewer } from '../../hooks/use-viewer.js';
import { dateLocale, t } from '../../i18n/index.js';
import { ROUTES } from '../../router/routes.js';
import { Alert, AlertDescription } from '../ui/alert.js';

/** Reminds whoever has no second step yet of the day from which they cannot sign in without one. */
export function SecondStepNotice(): ReactElement | null {
  const { viewer } = useSessionViewer();
  if (!viewer?.secondStepDue) {
    return null;
  }

  const date = new Date(viewer.secondStepDue).toLocaleDateString(dateLocale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return (
    <Alert className="mt-4 w-auto print:hidden">
      <ShieldCheck className="size-4" />
      <AlertDescription>
        {t(
          'From {date}, signing in takes two steps. Set up a passkey or an authenticator app before.',
          { date },
        )}{' '}
        <Link to={ROUTES.ACCOUNT} className="font-medium underline underline-offset-4">
          {t('Set it up now')}
        </Link>
      </AlertDescription>
    </Alert>
  );
}
