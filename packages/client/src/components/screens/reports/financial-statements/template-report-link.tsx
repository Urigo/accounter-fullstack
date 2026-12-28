import type { ReactElement } from 'react';
import { ExternalLink } from 'lucide-react';
import { t } from '../../../../i18n/index.js';
import { balanceSheetHref, profitAndLossHref } from '../../operations/annual-audit/report-links.js';
import type { StatementKey } from './settings-types.js';

/**
 * The dynamic report on the template a statement's amounts come from, over the period the
 * statement covers: the balance sheet up to the end of the year, the profit and loss for the year.
 * The same links the annual audit's step 5 gives, so both open the same report.
 */
export function templateReportHref(
  statement: StatementKey,
  ownerId: string | undefined,
  year: number,
  templateName: string,
): string {
  return statement === 'balanceSheet'
    ? balanceSheetHref(ownerId, year, templateName)
    : profitAndLossHref(ownerId, year, templateName);
}

type Props = {
  statement: StatementKey;
  /** The business whose statements these are; the active business when left out */
  ownerId?: string;
  year: number;
  /** The template the statement is built from; null when none is chosen */
  templateName: string | null;
};

/**
 * Above a statement's rows: which dynamic report template its amounts come from, as a link that
 * opens the dynamic report on that template and the statement's period, in a new tab. A statement
 * with no template says so instead.
 */
export function TemplateReportLink({
  statement,
  ownerId,
  year,
  templateName,
}: Props): ReactElement {
  return (
    <p
      className="mb-3 flex flex-wrap items-center gap-1 text-sm"
      data-testid={`template-report-${statement}`}
    >
      {templateName ? (
        <>
          <span className="text-gray-500">
            {t('The amounts come from the dynamic report template')}
          </span>
          <a
            href={templateReportHref(statement, ownerId, year, templateName)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium underline underline-offset-2"
            aria-label={t('Open the dynamic report on the template {name}', { name: templateName })}
          >
            <bdi dir="auto">{templateName}</bdi>
            <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        </>
      ) : (
        <span className="text-amber-800">
          {statement === 'balanceSheet'
            ? t(
                'No dynamic report template is chosen for the balance sheet, so there is no report to open.',
              )
            : t(
                'No dynamic report template is chosen for the profit and loss statement, so there is no report to open.',
              )}
        </span>
      )}
    </p>
  );
}
