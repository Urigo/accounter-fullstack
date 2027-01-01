import type { ReactElement } from 'react';
import { t } from '../../i18n/index.js';

/** By a Form 106 download: says that the form is partial while its year has not ended. */
export function PartialForm106Note({ year }: { year: number }): ReactElement | null {
  if (year < new Date().getFullYear()) {
    return null;
  }
  return (
    <p className="text-xs text-gray-600" data-testid="partial-form-106">
      {t('{year} has not ended yet, so Form 106 covers only the months paid so far.', { year })}
    </p>
  );
}
