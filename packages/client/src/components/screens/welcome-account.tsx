import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { t } from '../../i18n/index.js';
import { ROUTES } from '../../router/routes.js';
import { Button } from '../ui/button.js';
import { AccountScreen } from './account/index.js';

/** The account page for somebody who is in no business, and so has no app around it. */
export function WelcomeAccountPage(): ReactElement {
  return (
    <main className="mx-auto max-w-4xl space-y-4 px-4 py-10">
      <Button variant="outline" size="sm" asChild>
        <Link to={ROUTES.WELCOME}>{t('Back')}</Link>
      </Button>
      <AccountScreen />
    </main>
  );
}
