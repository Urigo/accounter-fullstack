import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { graphql } from 'react-relay';
import { Link } from 'react-router';
import { useSetAnnualAuditOpeningBalanceExplanation } from '@/hooks/use-set-annual-audit-opening-balance-explanation.js';
import { getFinancialEntityHref, ROUTES, type FinancialEntityRef } from '@/router/routes.js';
import type { AnnualAuditStepStatus } from '../../../../../gql/graphql.js';
import { formatLongDate, formatTimelessDate } from '../../../../../helpers/dates.js';
import type { TimelessDateString } from '../../../../../helpers/dates.js';
import { ltr, t } from '../../../../../i18n/index.js';
import type { ContinuingCheckQuery } from '../../../../../relay/__generated__/ContinuingCheckQuery.graphql.js';
import { useSectionQuery } from '../../../../../relay/section-query.js';
import { AccounterBarSpinner } from '../../../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../../../ui/alert.js';
import { Badge } from '../../../../ui/badge.js';
import { Button } from '../../../../ui/button.js';
import { Textarea } from '../../../../ui/textarea.js';
import { ApprovalControl } from '../approval-control.js';
import type { StepStatus } from '../step-base.js';

const checkQuery = graphql`
  query ContinuingCheckQuery($ownerId: UUID!, $year: Int!) {
    annualAuditOpeningBalanceCheck(ownerId: $ownerId, year: $year) {
      id
      closingDate
      source
      templateName
      capturedAt
      comparedCount
      unexplainedCount
      differences {
        id
        entityId
        entity {
          id
          name
          __typename
        }
        signedOff {
          formatted
        }
        books {
          formatted
        }
        difference {
          formatted
        }
        explanation
        explainedDifference {
          formatted
        }
        isExplained
      }
    }
  }
`;

type OpeningBalanceCheck = ContinuingCheckQuery['response']['annualAuditOpeningBalanceCheck'];
type Difference = OpeningBalanceCheck['differences'][number];

/** Where the signed-off figures came from, in a sentence. */
export function signedOffSourceText(check: OpeningBalanceCheck): string {
  const closingDate = formatTimelessDate(check.closingDate as TimelessDateString, 'dd/MM/yyyy');
  const capturedAt = check.capturedAt ? formatLongDate(new Date(check.capturedAt)) : '';
  switch (check.source) {
    case 'FINAL_BALANCE_SHEET':
      return t(
        'Compared with the final Balance Sheet "{templateName}" as of {closingDate}, captured on {capturedAt}.',
        { templateName: check.templateName ?? '', closingDate, capturedAt },
      );
    case 'YEAR_END_LOCK':
      return t(
        'Compared with the balances frozen when the ledger was locked through {closingDate}, on {capturedAt}.',
        { closingDate, capturedAt },
      );
    default:
      return '';
  }
}

/** Why the step cannot be completed yet, or null when it can. */
export function completionBlockedReason(check: OpeningBalanceCheck | undefined): string | null {
  if (!check || check.unexplainedCount === 0) return null;
  return check.unexplainedCount === 1
    ? t('1 difference has no explanation. Explain it before marking the step as done.')
    : t(
        '{count} differences have no explanation. Explain each one before marking the step as done.',
        {
          count: check.unexplainedCount,
        },
      );
}

function DifferenceRow({
  difference,
  ownerId,
  year,
  onSaved,
}: {
  difference: Difference;
  ownerId: string;
  year: number;
  onSaved: () => void;
}): ReactElement {
  const [text, setText] = useState(difference.explanation ?? '');
  useEffect(() => setText(difference.explanation ?? ''), [difference.explanation]);
  const { fetching, setExplanation } = useSetAnnualAuditOpeningBalanceExplanation();

  const save = useCallback(async () => {
    const result = await setExplanation({
      input: { ownerId, year, entityId: difference.entityId, explanation: text.trim() || null },
    });
    if (result) onSaved();
  }, [setExplanation, ownerId, year, difference.entityId, text, onSaved]);

  const unchanged = text.trim() === (difference.explanation ?? '').trim();

  return (
    <li className="space-y-2 rounded-md border p-3" data-testid="opening-balance-difference">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {difference.entity ? (
          <Link
            to={getFinancialEntityHref(difference.entity as FinancialEntityRef)}
            target="_blank"
            rel="noreferrer"
            className="text-sm font-medium text-hc-accent-fg underline-offset-4 hover:underline"
          >
            {difference.entity.name}
          </Link>
        ) : (
          <span className="text-sm font-medium" dir="ltr">
            {difference.entityId}
          </span>
        )}
        {difference.isExplained ? (
          <Badge variant="secondary">{t('Explained')}</Badge>
        ) : difference.explanation && difference.explainedDifference ? (
          <Badge variant="destructive">
            {t('Explained for a difference of {amount}', {
              amount: ltr(difference.explainedDifference.formatted),
            })}
          </Badge>
        ) : (
          <Badge variant="destructive">{t('Needs an explanation')}</Badge>
        )}
      </div>
      <dl className="grid grid-cols-3 gap-2 text-xs">
        <div>
          <dt className="text-muted-foreground">{t('Signed off')}</dt>
          <dd dir="ltr" className="text-start">
            {difference.signedOff.formatted}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('Books')}</dt>
          <dd dir="ltr" className="text-start">
            {difference.books.formatted}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('Difference')}</dt>
          <dd dir="ltr" className="text-start font-medium">
            {difference.difference.formatted}
          </dd>
        </div>
      </dl>
      <Textarea
        value={text}
        onChange={event => setText(event.target.value)}
        rows={2}
        className="text-xs"
        placeholder={t('Why do the books differ from the signed-off balance?')}
      />
      <Button size="sm" disabled={fetching || unchanged} onClick={save}>
        {fetching ? t('Saving…') : t('Save explanation')}
      </Button>
    </li>
  );
}

/**
 * Step 3 for a business whose previous year is already in Accounter: the previous year's closing
 * balances in the books against the figures the accountant signed off, each difference with its
 * explanation, and the approval, which waits until every difference is explained.
 */
export function ContinuingOpeningBalanceCheck({
  ownerId,
  year,
  stepId,
  initialStatus,
  initialNotes,
  onSaved,
  isOpen = true,
}: {
  ownerId: string;
  year: number;
  stepId: string;
  initialStatus?: AnnualAuditStepStatus;
  initialNotes?: string | null;
  onSaved: (status: StepStatus) => void;
  /** Whether the step is open. It stays rendered while closed, so opening it again checks again */
  isOpen?: boolean;
}): ReactElement {
  const [{ data, fetching, error }, refetch] = useSectionQuery<ContinuingCheckQuery>(checkQuery, {
    ownerId,
    year,
  });
  const refresh = useCallback(() => void refetch(), [refetch]);
  const wasOpen = useRef(isOpen);
  useEffect(() => {
    if (isOpen && !wasOpen.current) {
      refresh();
    }
    wasOpen.current = isOpen;
  }, [isOpen, refresh]);
  const check = data?.annualAuditOpeningBalanceCheck;

  const trialBalanceLink = (
    <a
      href={ROUTES.REPORTS.TRIAL_BALANCE({
        toDate: `${year - 1}-12-31` as TimelessDateString,
        ownerIds: [ownerId],
      })}
      target="_blank"
      rel="noreferrer"
      onClick={event => event.stopPropagation()}
      className="text-sm text-hc-accent-fg underline-offset-4 hover:underline"
    >
      {t('View prior-year ({year}) trial balance →', { year: year - 1 })}
    </a>
  );

  let body: ReactElement;
  if (fetching && !check) {
    body = (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <AccounterBarSpinner />
        {t('Comparing the books with the signed-off balances…')}
      </div>
    );
  } else if (error || !check) {
    body = (
      <Alert variant="destructive">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>{t('The opening balances could not be checked')}</AlertTitle>
        <AlertDescription className="pb-4">{error?.message}</AlertDescription>
        {trialBalanceLink}
      </Alert>
    );
  } else if (check.source === 'NONE') {
    body = (
      <Alert>
        <Info className="h-4 w-4" />
        <AlertTitle>{t('No signed-off balances to compare with')}</AlertTitle>
        <AlertDescription className="pb-4">
          {t(
            "There is no baseline of the previous year's final Balance Sheet (step 9), and the ledger was not locked through 31 December. Review the prior-year trial balance and approve once confirmed.",
          )}
        </AlertDescription>
        {trialBalanceLink}
      </Alert>
    );
  } else {
    body = (
      <div className="space-y-3">
        <Alert>
          {check.differences.length === 0 ? (
            <CheckCircle2 className="h-4 w-4" />
          ) : (
            <AlertTriangle className="h-4 w-4" />
          )}
          <AlertTitle>
            {check.differences.length === 0
              ? t('The books agree with the signed-off balances')
              : t('{count} of {compared} accounts differ from the signed-off balances', {
                  count: check.differences.length,
                  compared: check.comparedCount,
                })}
          </AlertTitle>
          <AlertDescription className="pb-4">
            {signedOffSourceText(check)} {t('Amounts are debit positive.')}
          </AlertDescription>
          {trialBalanceLink}
        </Alert>
        {check.differences.length > 0 && (
          <ul className="space-y-2">
            {check.differences.map(difference => (
              <DifferenceRow
                key={difference.id}
                difference={difference}
                ownerId={ownerId}
                year={year}
                onSaved={refresh}
              />
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="ms-8 space-y-3">{body}</div>
      <div className="ps-8">
        <ApprovalControl
          ownerId={ownerId}
          year={year}
          stepId={stepId}
          initialStatus={initialStatus}
          initialNotes={initialNotes}
          onSaved={onSaved}
          completionBlockedReason={completionBlockedReason(check)}
        />
      </div>
    </>
  );
}
