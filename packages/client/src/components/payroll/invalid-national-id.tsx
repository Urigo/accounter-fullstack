import type { ReactElement } from 'react';
import { t } from '../../i18n/index.js';

/** Under the ID field of an Israeli employee, when the number fails its check digit. */
export function InvalidNationalId(): ReactElement {
  return (
    <p role="alert" className="text-xs text-red-600">
      {t('This is not a valid ID number: check for a missing or mistyped digit')}
    </p>
  );
}
