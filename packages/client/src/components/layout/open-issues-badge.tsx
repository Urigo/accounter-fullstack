import type { ReactElement } from 'react';
import { MessageSquareWarning } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAfterPageLoad } from '../../hooks/use-after-page-load.js';
import { useOpenIssuesCount } from '../../hooks/use-open-issues-count.js';
import { ROUTES } from '../../router/routes.js';
import { Tooltip } from '../common/tooltip.js';

/** The badge itself: how many issues are open, linking to the Discussions page's open issues. */
export function OpenIssuesBadgeView({ count }: { count: number }): ReactElement | null {
  if (count === 0) {
    return null;
  }
  const issues = `${count} open issue${count === 1 ? '' : 's'}`;
  return (
    <Tooltip asChild content={`${issues} in discussions`}>
      <Link
        to={ROUTES.CHARGES.DISCUSSIONS()}
        aria-label={issues}
        className="flex h-8 items-center gap-1 rounded-full bg-sky-100 px-2.5 text-sm font-medium text-sky-900 hover:bg-sky-200"
        data-slot="open-issues-badge"
      >
        <MessageSquareWarning className="size-4" />
        <span>{count.toLocaleString()}</span>
        <span className="hidden xl:inline">open</span>
      </Link>
    </Tooltip>
  );
}

/**
 * How many discussion issues are open (V4), linking to them. Hidden when there are none, like the
 * "to fix" badge beside it; the Discussions page shows the number always.
 */
export function OpenIssuesBadge(): ReactElement | null {
  return <OpenIssuesBadgeView count={useOpenIssuesCount({ pause: !useAfterPageLoad() })} />;
}
