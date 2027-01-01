import { useId, type ReactElement, type ReactNode } from 'react';
import { CircleX, Mail, TriangleAlert } from 'lucide-react';
import { formatTimelessDate, type TimelessDateString } from '../../../../helpers/dates.js';
import { getDocumentNameFromType } from '../../../../helpers/documents.js';
import { useCheckUnconfirmedDocuments } from '../../../../hooks/use-check-unconfirmed-documents.js';
import { inOneLine, t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import { cn } from '../../../../lib/utils.js';
import { wholeAmount } from '../../../contracts/contracts-totals.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Button } from '../../../ui/button.js';
import { Checkbox } from '../../../ui/checkbox.js';
import { Label } from '../../../ui/label.js';
import { Spinner } from '../../../ui/spinner.js';
import { draftAmount, hasVat, totalOf } from './draft-amount.js';
import type { IssueReview, ReviewedDocument } from './use-issue-review.js';

function Finding({ isProblem, text }: { isProblem: boolean; text: string }): ReactElement {
  const Icon = isProblem ? CircleX : TriangleAlert;
  return (
    <p className={cn('flex gap-1 text-xs', isProblem ? 'text-hc-danger' : 'text-hc-warning')}>
      <Icon className="mt-px size-3.5 shrink-0" />
      {serverText(text)}
    </p>
  );
}

function Document({ document, check }: ReviewedDocument): ReactElement {
  return (
    <li className="flex items-start justify-between gap-4 px-3 py-2 text-sm">
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium wrap-anywhere">
          <bdi>{document.client?.name ?? t('No client')}</bdi>
        </p>
        <p className="text-xs text-muted-foreground wrap-anywhere">
          {inOneLine([
            getDocumentNameFromType(document.type),
            document.description,
            document.date && formatTimelessDate(document.date as TimelessDateString),
          ])}
        </p>
        {!!check?.recipients.length && check.problems.length === 0 && (
          <p className="flex gap-1 text-xs text-muted-foreground">
            <Mail className="mt-px size-3.5 shrink-0" aria-label={t('Emailed to')} />
            <bdi dir="ltr" className="wrap-anywhere">
              {check.recipients.join(', ')}
            </bdi>
          </p>
        )}
        {check?.problems.map(text => (
          <Finding key={text} isProblem text={text} />
        ))}
        {check?.warnings.map(text => (
          <Finding key={text} isProblem={false} text={text} />
        ))}
      </div>
      <p className="shrink-0 text-end tabular-nums">
        <bdi dir="ltr" className="font-medium">
          {wholeAmount(draftAmount(document))}
        </bdi>
        {hasVat(document) && (
          <span className="block text-xs text-muted-foreground">{t('plus VAT')}</span>
        )}
      </p>
    </li>
  );
}

function Group({
  title,
  total,
  rows,
  children,
}: {
  title: string;
  total?: string;
  rows: readonly ReviewedDocument[];
  children?: ReactNode;
}): ReactElement | null {
  const id = useId();
  return rows.length === 0 ? null : (
    <section aria-labelledby={id} className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <h4 id={id} className="font-semibold">
          {title}{' '}
          <span className="font-normal text-muted-foreground tabular-nums">{rows.length}</span>
        </h4>
        {total && (
          <bdi dir="ltr" className="pe-3 font-semibold tabular-nums">
            {total}
          </bdi>
        )}
      </div>
      {children}
      <ul className="divide-y rounded-lg border">
        {rows.map(row => (
          <Document {...row} key={row.key} />
        ))}
      </ul>
    </section>
  );
}

/**
 * The documents of a review as they will be sent, with what was found about them: what is left out
 * first, then what to look at, then the rest. The warnings are ticked off here.
 */
export function ReviewedDocuments({
  review: {
    leftOut,
    toIssue,
    isChecking,
    checkFailure,
    recheck,
    warningCount,
    isLookedAt,
    setLookedAt,
  },
}: {
  review: IssueReview;
}): ReactElement {
  const id = useId();
  const { checkUnconfirmedDocuments, fetching: isLooking } = useCheckUnconfirmedDocuments();
  const hasWarnings = ({ check }: ReviewedDocument): boolean => !!check?.warnings.length;

  return (
    <div className="space-y-4">
      {isChecking && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner />
          {t('Checking what was issued already, and who it is sent to')}
        </p>
      )}
      {checkFailure && (
        <Alert variant="destructive">
          <AlertTitle>{t("Couldn't check the documents, so they can't be issued")}</AlertTitle>
          <AlertDescription className="space-y-2">
            <p className="wrap-anywhere">{checkFailure}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void recheck()}>
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <Group title={t('Left out')} rows={leftOut}>
        {leftOut.some(({ check }) => check?.isUnconfirmed) && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isLooking}
            onClick={() => void checkUnconfirmedDocuments().then(recheck)}
          >
            {isLooking && <Spinner />}
            {t('Look in Green Invoice')}
          </Button>
        )}
      </Group>
      <Group
        title={t('To issue')}
        // Of one document it would say the same twice
        total={toIssue.length > 1 ? totalOf(toIssue.map(({ document }) => document)) : undefined}
        rows={[...toIssue.filter(hasWarnings), ...toIssue.filter(row => !hasWarnings(row))]}
      />
      {warningCount > 0 && (
        <div className="flex items-center gap-2">
          <Checkbox
            id={id}
            checked={isLookedAt}
            onCheckedChange={checked => setLookedAt(checked === true)}
          />
          <Label htmlFor={id}>
            {warningCount === 1
              ? t('I looked at the warning')
              : t('I looked at the {count} warnings', { count: warningCount })}
          </Label>
        </div>
      )}
    </div>
  );
}
