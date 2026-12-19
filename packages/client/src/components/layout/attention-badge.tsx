import { useContext, useMemo, type ReactElement } from 'react';
import { CircleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useQuery } from 'urql';
import {
  HeaderAttentionCountDocument,
  MissingChargeInfo,
  type ChargeFilter,
} from '../../gql/graphql.js';
import { dayAfter } from '../../helpers/dates.js';
import { useAfterPageLoad } from '../../hooks/use-after-page-load.js';
import { t } from '../../i18n/index.js';
import { UserContext } from '../../providers/index.js';
import { ROUTES } from '../../router/routes.js';
import { Tooltip } from '../common/tooltip.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query HeaderAttentionCount($filters: ChargeFilter) {
    charges(filters: $filters, first: 0) {
      totalCount
    }
  }
`;

/**
 * The charges that need work: those validation reports as missing anything, in the period the
 * ledger lock leaves open (everything when there is no lock). A locked period cannot be fixed
 * anyway, so counting it would only keep the number from ever reaching zero.
 */
export function attentionFilter(ledgerLock: string | null | undefined): ChargeFilter {
  const filter: ChargeFilter = { missingInfo: Object.values(MissingChargeInfo) };
  if (ledgerLock) {
    filter.fromAnyDate = dayAfter(ledgerLock);
  }
  return filter;
}

/** How many charges in the open period need work, linking to them. Hidden when there are none. */
export function AttentionBadge(): ReactElement | null {
  const { userContext } = useContext(UserContext);
  const ledgerLock = userContext?.context.ledgerLock;
  const filters = useMemo(() => attentionFilter(ledgerLock), [ledgerLock]);
  const [{ data }] = useQuery({
    query: HeaderAttentionCountDocument,
    variables: { filters },
    pause: !useAfterPageLoad(),
  });

  const count = data?.charges.totalCount ?? 0;
  if (count === 0) {
    return null;
  }

  const since = filters.fromAnyDate;
  const tooltip = since
    ? count === 1
      ? t('1 charge since {date} missing information', { date: since })
      : t('{count} charges since {date} missing information', { count, date: since })
    : count === 1
      ? t('1 charge missing information')
      : t('{count} charges missing information', { count });
  return (
    <Tooltip asChild content={tooltip}>
      <Link
        to={ROUTES.CHARGES.ALL(filters)}
        className="flex h-8 items-center gap-1 rounded-full bg-amber-100 px-2.5 text-sm font-medium text-amber-900 hover:bg-amber-200"
        data-slot="attention-badge"
      >
        <CircleAlert className="size-4" />
        <span>{count.toLocaleString()}</span>
        <span className="hidden xl:inline">{t('to fix')}</span>
      </Link>
    </Tooltip>
  );
}
