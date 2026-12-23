import type { ReactElement } from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import type { CombinedError } from 'urql';
import { describePayrollError, isUnavailableError } from '../../helpers/payroll.js';
import { t } from '../../i18n/index.js';
import { Alert, AlertDescription, AlertTitle } from '../ui/alert.js';

type Props = {
  error: CombinedError | undefined;
  /** what was being loaded, e.g. "the payroll preview" */
  subject: string;
};

/**
 * A failed payroll request, in words. The calculation engine and the forms are installed
 * separately, so their absence is explained as such rather than shown as a failure.
 */
export function PayrollErrorAlert({ error, subject }: Props): ReactElement | null {
  if (!error) {
    return null;
  }
  const info = describePayrollError(error);
  if (isUnavailableError(info)) {
    return (
      <Alert className="border-amber-300 bg-amber-50">
        <Info className="size-4" />
        <AlertTitle>{t('Not available yet')}</AlertTitle>
        <AlertDescription>{info.message}</AlertDescription>
      </Alert>
    );
  }
  return (
    <Alert variant="destructive">
      <AlertTriangle className="size-4" />
      <AlertTitle>{t('Could not load {subject}', { subject })}</AlertTitle>
      <AlertDescription>{info.message}</AlertDescription>
    </Alert>
  );
}
