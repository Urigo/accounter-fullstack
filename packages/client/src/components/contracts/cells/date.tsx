import type { ReactElement } from 'react';
import type { TimelessDateString } from '@/helpers/index.js';
import { numericDateLocale } from '../../../i18n/index.js';

type Props = {
  timelessDate: TimelessDateString;
};

export const DateCell = ({ timelessDate }: Props): ReactElement => {
  return (
    <p className="text-sm font-medium">
      {new Date(timelessDate).toLocaleDateString(numericDateLocale, { timeZone: 'UTC' })}
    </p>
  );
};
