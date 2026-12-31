import { useContext, type ReactElement } from 'react';
import { Cable } from 'lucide-react';
import { Link } from 'react-router';
import { t } from '../../i18n/index.js';
import { UserContext } from '../../providers/user-context.js';
import { ROUTES } from '../../router/routes.js';
import { Button } from '../ui/button.js';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '../ui/empty.js';

/** What the NetSuite screens show a business that has not connected its account. */
export function NotConnected(): ReactElement {
  const { userContext } = useContext(UserContext);
  const businessId = userContext?.context.adminBusinessId;

  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Cable />
        </EmptyMedia>
        <EmptyTitle>{t('NetSuite is not connected')}</EmptyTitle>
        <EmptyDescription>
          {t('The owner connects it on the page of the business, under Admin Config.')}
        </EmptyDescription>
      </EmptyHeader>
      {businessId && (
        <EmptyContent>
          <Button asChild>
            <Link to={ROUTES.BUSINESSES.DETAIL_TAB(businessId, 'admin-config')}>
              {t('Connect NetSuite')}
            </Link>
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}
