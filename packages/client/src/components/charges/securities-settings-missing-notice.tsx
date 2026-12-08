import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/router/routes.js';
import { Button } from '../ui/button.js';

/**
 * The body of the notice shown when a financial charge needs securities settings the business has
 * not chosen yet: the server's explanation, and a link to the business's Admin tab, where the
 * Securities settings card is. The link opens a new tab, so the screen that asked stays as it was
 * and the charge can be generated again from it once the settings are saved.
 */
export function SecuritiesSettingsMissingNotice({
  message,
  ownerId,
}: {
  message: string;
  ownerId: string;
}): ReactElement {
  return (
    <div className="flex flex-col gap-1">
      <span>{message}</span>
      <Button asChild variant="link" className="h-auto justify-start p-0">
        <Link
          to={ROUTES.BUSINESSES.DETAIL_TAB(ownerId, 'admin')}
          target="_blank"
          rel="noreferrer"
          onClick={event => event.stopPropagation()}
        >
          Open the Securities settings
        </Link>
      </Button>
    </div>
  );
}
