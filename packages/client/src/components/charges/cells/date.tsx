import { type ReactElement } from 'react';
import { formatTimelessDate, type TimelessDateString } from '@/helpers/index.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment ChargesTableDateFields on Charge {
    id
    minEventDate
    minDebitDate
    minDocumentsDate
    maxDebitDate
    maxEventDate
    maxDocumentsDate
  }
`;

type ChargeDate = TimelessDateString | null | undefined;

export function getDateProps({
  minDebitDate,
  minEventDate,
  minDocumentsDate,
  maxDebitDate,
  maxEventDate,
  maxDocumentsDate,
}: {
  minDebitDate: ChargeDate;
  minEventDate: ChargeDate;
  minDocumentsDate: ChargeDate;
  maxDebitDate: ChargeDate;
  maxEventDate: ChargeDate;
  maxDocumentsDate: ChargeDate;
}): DateProps | undefined {
  if (!minDocumentsDate && !minEventDate && !minDebitDate) {
    return undefined;
  }
  const isDate = (date: ChargeDate): date is TimelessDateString => !!date;
  // `yyyy-mm-dd` strings sort chronologically
  const minDates = [minDocumentsDate, minEventDate, minDebitDate].filter(isDate).sort();
  const maxDates = [maxDocumentsDate, maxEventDate, maxDebitDate].filter(isDate).sort();
  const mostMinDate = minDates[0];
  const mostMaxDate = maxDates[maxDates.length - 1];

  const displayDate = minDocumentsDate || minEventDate || minDebitDate;

  return {
    date: displayDate ?? undefined,
    mostMinDate,
    mostMaxDate,
  };
}

export type DateProps = {
  date?: TimelessDateString;
  mostMinDate?: TimelessDateString;
  mostMaxDate?: TimelessDateString;
};

/** `dd/MM`, or `dd/MM/yy` when the range spans years: the range is a hint, kept to one line. */
function rangeLabel(from: TimelessDateString, to: TimelessDateString): string {
  const pattern = from.slice(0, 4) === to.slice(0, 4) ? 5 : 8;
  return `${formatTimelessDate(from).slice(0, pattern)} – ${formatTimelessDate(to).slice(0, pattern)}`;
}

export const DateCell = ({ date, mostMinDate, mostMaxDate }: DateProps): ReactElement => {
  return (
    <>
      <div>{date && formatTimelessDate(date)}</div>
      {mostMinDate && mostMaxDate && mostMinDate !== mostMaxDate ? (
        <div
          className="text-xs whitespace-nowrap text-gray-500"
          title={`${formatTimelessDate(mostMinDate)} – ${formatTimelessDate(mostMaxDate)}`}
        >
          {rangeLabel(mostMinDate, mostMaxDate)}
        </div>
      ) : null}
    </>
  );
};
