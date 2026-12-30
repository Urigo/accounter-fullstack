import type { ReactElement } from 'react';
import { Copy } from 'lucide-react';
import { graphql } from 'react-relay';
import { AccounterBarSpinner } from '@/components/ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Button } from '@/components/ui/button.js';
import { ltr, t } from '../../../i18n/index.js';
import type { DepreciationOpeningReclassificationDraftQuery } from '../../../relay/__generated__/DepreciationOpeningReclassificationDraftQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { depreciationCategoryLabel } from '../../common/depreciation/depreciation-category-label.js';

const depreciationOpeningReclassificationDraftQuery = graphql`
  query DepreciationOpeningReclassificationDraftQuery($year: Int!) {
    depreciationOpeningReclassificationDraft(year: $year) {
      id
      date
      groups {
        category {
          id
          name
          percentage
        }
        openingAccumulatedDepreciation {
          raw
          formatted
        }
        accountBefore {
          id
          name
        }
        accountFrom {
          id
          name
        }
      }
      lines {
        debitAccount {
          id
          name
        }
        creditAccount {
          id
          name
        }
        amount {
          raw
          formatted
        }
        openingAccumulatedDepreciation {
          formatted
        }
        alreadyTransferred {
          raw
          formatted
        }
      }
      balances {
        account {
          id
          name
        }
        ledgerBalance {
          formatted
        }
        assetBasedBalance {
          formatted
        }
        difference {
          raw
          formatted
        }
      }
      postedTransfers {
        id
        date
        debitAccount {
          id
          name
        }
        creditAccount {
          id
          name
        }
        amount {
          formatted
        }
        description
      }
    }
  }
`;

/**
 * The lines still to post, as tab-separated text a spreadsheet or a manual entry form takes:
 * date, account to debit, account to credit, amount
 */
export function openingEntryText(draft: {
  date: string;
  lines: readonly {
    debitAccount: { name: string };
    creditAccount: { name: string };
    amount: { raw: number };
  }[];
}): string {
  return draft.lines
    .filter(line => line.amount.raw !== 0)
    .map(line =>
      [draft.date, line.debitAccount.name, line.creditAccount.name, line.amount.raw].join('\t'),
    )
    .join('\n');
}

type Props = {
  /** The tax year whose 1 January the entry is dated */
  year: number;
};

/**
 * The draft of the entry that moves the accumulated depreciation of earlier years onto the
 * categories' own accounts at 1 January of `year`. It posts nothing: the bookkeeper copies it into
 * a manual entry.
 */
export function DepreciationOpeningReclassificationDraft({ year }: Props): ReactElement | null {
  const [{ data, fetching, error }] =
    useSectionQuery<DepreciationOpeningReclassificationDraftQuery>(
      depreciationOpeningReclassificationDraftQuery,
      { year },
    );
  const draft = data?.depreciationOpeningReclassificationDraft;

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>{t('Failed to load the opening entry draft')}</AlertTitle>
        <AlertDescription>{error.message}</AlertDescription>
      </Alert>
    );
  }
  if (!draft) {
    return fetching ? <AccounterBarSpinner /> : null;
  }

  const toPost = draft.lines.filter(line => line.amount.raw !== 0);
  const unexplained = draft.balances.filter(balance => balance.difference.raw !== 0);

  return (
    <div className="flex flex-col gap-3 rounded-md border p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-medium">{t('Opening entry draft for {date}', { date: draft.date })}</h4>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={toPost.length === 0}
          onClick={() => void navigator.clipboard.writeText(openingEntryText(draft))}
        >
          <Copy className="size-4" />
          {t('Copy the lines')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t(
          'Nothing here is posted. Enter these lines as a manual entry dated 1 January: they move the accumulated depreciation of earlier years onto the new accounts. Without the entry the earlier years stay on the old account in the balance sheet and in form 6111, and a later sale or write-off of an older asset, which debits its whole accumulated depreciation to the new account, leaves the new account wrong.',
        )}
      </p>

      {draft.lines.length === 0 ? (
        <p className="text-muted-foreground">
          {t('No category changes its account in this year, so there is nothing to move.')}
        </p>
      ) : (
        <table className="w-full">
          <thead>
            <tr className="text-muted-foreground">
              <th className="py-1 text-start font-medium">{t('Debit')}</th>
              <th className="py-1 text-start font-medium">{t('Credit')}</th>
              <th className="py-1 text-end rtl:text-start font-medium">
                {t('By the asset records')}
              </th>
              <th className="py-1 text-end rtl:text-start font-medium">{t('Already moved')}</th>
              <th className="py-1 text-end rtl:text-start font-medium">{t('Still to post')}</th>
            </tr>
          </thead>
          <tbody>
            {draft.lines.map(line => (
              <tr key={`${line.debitAccount.id}:${line.creditAccount.id}`} className="border-t">
                <td className="py-1">{line.debitAccount.name}</td>
                <td className="py-1">{line.creditAccount.name}</td>
                <td className="py-1 text-end rtl:text-start">
                  <bdi dir="ltr">{line.openingAccumulatedDepreciation.formatted}</bdi>
                </td>
                <td className="py-1 text-end rtl:text-start">
                  <bdi dir="ltr">{line.alreadyTransferred.formatted}</bdi>
                </td>
                <td className="py-1 text-end rtl:text-start font-medium">
                  <bdi dir="ltr">{line.amount.formatted}</bdi>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {draft.postedTransfers.length > 0 && (
        <Alert>
          <AlertTitle>
            {t('Entries from this year on already move amounts between these accounts')}
          </AlertTitle>
          <AlertDescription>
            <p>
              {t(
                "The draft takes them off. If one of them moves a group's share of a year's depreciation and not its opening balance, remove it before regenerating that year's depreciation charge, or the share is counted twice.",
              )}
            </p>
            <ul className="mt-1 list-disc ps-5">
              {draft.postedTransfers.map(transfer => (
                <li key={transfer.id}>
                  {t('{date}: {amount} from {debit} to {credit}', {
                    date: transfer.date,
                    amount: ltr(transfer.amount.formatted),
                    debit: transfer.debitAccount.name,
                    credit: transfer.creditAccount.name,
                  })}
                  {transfer.description ? ` (${transfer.description})` : ''}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {draft.groups.length > 0 && (
        <table className="w-full">
          <thead>
            <tr className="text-muted-foreground">
              <th className="py-1 text-start font-medium">{t('Depreciation category')}</th>
              <th className="py-1 text-start font-medium">{t('Account until now')}</th>
              <th className="py-1 text-start font-medium">{t('Account from this year')}</th>
              <th className="py-1 text-end rtl:text-start font-medium">
                {t('Accumulated depreciation at 1 January')}
              </th>
            </tr>
          </thead>
          <tbody>
            {draft.groups.map(group => (
              <tr key={group.category.id} className="border-t">
                <td className="py-1">{depreciationCategoryLabel(group.category)}</td>
                <td className="py-1">{group.accountBefore.name}</td>
                <td className="py-1">{group.accountFrom.name}</td>
                <td className="py-1 text-end rtl:text-start">
                  <bdi dir="ltr">{group.openingAccumulatedDepreciation.formatted}</bdi>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {unexplained.length > 0 && (
        <Alert>
          <AlertTitle>{t('The ledger and the asset records differ')}</AlertTitle>
          <AlertDescription>
            <p>
              {t(
                'At 31 December of the year before, the balance of the old account is not what the asset records give. The difference comes from manual entries or earlier transfers and is not part of the draft.',
              )}
            </p>
            <ul className="mt-1 list-disc ps-5">
              {unexplained.map(balance => (
                <li key={balance.account.id}>
                  {t(
                    '{account}: ledger {ledger}, asset records {records}, difference {difference}',
                    {
                      account: balance.account.name,
                      ledger: ltr(balance.ledgerBalance.formatted),
                      records: ltr(balance.assetBasedBalance.formatted),
                      difference: ltr(balance.difference.formatted),
                    },
                  )}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
