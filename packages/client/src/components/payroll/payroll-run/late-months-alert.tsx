import type { ReactElement } from 'react';
import { Info } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { t } from '../../../i18n/index.js';
import type { LateMonthsAlert_preview$key } from '../../../relay/__generated__/LateMonthsAlert_preview.graphql.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { MonthList } from './earlier-months-alert.js';

const previewFragment = graphql`
  fragment LateMonthsAlert_preview on PayrollPreview {
    lateMonths {
      month
      allWorkers
      workers {
        id
        name
      }
    }
  }
`;

type Props = {
  preview: LateMonthsAlert_preview$key;
};

/**
 * Tells the reviewer that the month's payslips make up for earlier months, which were stored only
 * after a later one was finalized: why their income tax is not a regular month's.
 */
export function LateMonthsAlert({ preview }: Props): ReactElement | null {
  const { lateMonths } = useFragment(previewFragment, preview);
  if (lateMonths.length === 0) {
    return null;
  }

  return (
    <Alert className="border-sky-300 bg-sky-50" data-testid="late-months">
      <Info className="size-4" />
      <AlertTitle>
        {lateMonths.length > 1
          ? t('This month makes up for {count} earlier months', { count: lateMonths.length })
          : t('This month makes up for an earlier month')}
      </AlertTitle>
      <AlertDescription className="space-y-2">
        <div>
          {t('Stored only after a later month of the tax year was finalized:')}
          <MonthList months={lateMonths} />
        </div>
        <p>
          {t(
            'Finalized payslips cannot be changed, so the income tax and taxable benefits they left out are in this month’s payslips. These can be higher or lower than in a regular month.',
          )}
        </p>
      </AlertDescription>
    </Alert>
  );
}
