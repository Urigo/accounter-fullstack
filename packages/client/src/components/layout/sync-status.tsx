import { type ReactElement } from 'react';
import { RefreshCw } from 'lucide-react';
import { useQuery } from 'urql';
import { HeaderSyncStatusDocument } from '../../gql/graphql.js';
import { useAfterPageLoad } from '../../hooks/use-after-page-load.js';
import { t } from '../../i18n/index.js';
import { cn } from '../../lib/utils.js';
import { Button } from '../ui/button.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query HeaderSyncStatus {
    allFinancialAccounts {
      id
      name
      type
      lastImportedAt
    }
  }
`;

const HOUR_MS = 3_600_000;
/** No import into any account for this long means the scrapes have stopped. */
export const STALE_OVERALL_HOURS = 72;
/** An account with no import for this long is marked in the list: it may have stopped syncing. */
export const STALE_ACCOUNT_HOURS = 24 * 7;

// Typed as a Date by codegen, but a JSON response carries the ISO string.
type AccountImport = { id: string; name: string; lastImportedAt: Date | string | null };

export type SyncSummary = {
  /** the newest import across all accounts, null when no account has any */
  latest: Date | null;
  /** no import in any account for STALE_OVERALL_HOURS */
  stale: boolean;
  /** accounts with imports, newest first, then those without */
  accounts: Array<{ id: string; name: string; lastImportedAt: Date | null; stale: boolean }>;
};

export function summarizeSync(accounts: AccountImport[], now: Date): SyncSummary {
  const rows = accounts
    .map(account => {
      const lastImportedAt = account.lastImportedAt ? new Date(account.lastImportedAt) : null;
      return {
        id: account.id,
        name: account.name,
        lastImportedAt,
        stale:
          lastImportedAt !== null &&
          now.getTime() - lastImportedAt.getTime() > STALE_ACCOUNT_HOURS * HOUR_MS,
      };
    })
    .sort(
      (a, b) =>
        (b.lastImportedAt?.getTime() ?? -Infinity) - (a.lastImportedAt?.getTime() ?? -Infinity),
    );
  const latest = rows[0]?.lastImportedAt ?? null;
  return {
    latest,
    stale: latest !== null && now.getTime() - latest.getTime() > STALE_OVERALL_HOURS * HOUR_MS,
    accounts: rows,
  };
}

/**
 * "just now", "5m ago", "3h ago", "4d ago". Written out rather than date-fns' formatDistance, whose
 * locale tables would land in the first bundle with the header.
 */
export function formatAgo(date: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return t('just now');
  if (minutes < 60) return t('{minutes}m ago', { minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return t('{hours}h ago', { hours });
  return t('{days}d ago', { days: Math.floor(hours / 24) });
}

/**
 * When bank and card data last came in. It goes by when transactions were imported, not by when a
 * scrape ran: a scrape that found nothing new leaves the time as it was.
 */
export function SyncStatus(): ReactElement | null {
  const [{ data }] = useQuery({
    query: HeaderSyncStatusDocument,
    pause: !useAfterPageLoad(),
  });

  if (!data) {
    return null;
  }
  const now = new Date();
  const summary = summarizeSync(data.allFinancialAccounts, now);
  if (!summary.latest) {
    return null;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={cn(
            'h-8 gap-1.5 px-2 font-normal',
            summary.stale ? 'text-amber-700' : 'text-muted-foreground',
          )}
          title={t('When bank and card transactions last came in')}
          data-slot="sync-status"
        >
          <RefreshCw className="size-4" />
          <span className="hidden xl:inline">
            {t('Synced {ago}', { ago: formatAgo(summary.latest, now) })}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          {t('Latest import per account')}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {summary.accounts.map(account => (
          <DropdownMenuItem
            key={account.id}
            className="flex justify-between gap-4"
            onSelect={event => event.preventDefault()}
          >
            <span className="truncate">{account.name}</span>
            <span
              className={cn(
                'shrink-0 text-xs',
                account.stale ? 'text-amber-700' : 'text-muted-foreground',
              )}
            >
              {account.lastImportedAt ? formatAgo(account.lastImportedAt, now) : t('never')}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
