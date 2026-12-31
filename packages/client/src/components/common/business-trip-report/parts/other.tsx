import type { ReactElement } from 'react';
import { differenceInDays } from 'date-fns';
import { BusinessTripReportOtherFieldsFragmentDoc } from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import { t } from '../../../../i18n/index.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';
import { AddOtherExpense } from '../buttons/add-other-expense.js';
import { CoreExpenseHeader } from './core-expense-row.js';
import { OtherRow } from './other-row.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment BusinessTripReportOtherFields on BusinessTrip {
    id
    dates {
      start
      end
    }
    otherExpenses {
      id
      date
      ...BusinessTripReportOtherRowFields
    }
  }
`;

/** Somewhat less than the 10 months from which the server recognises the school of children */
const LONG_STAY_DAYS = 300;

interface Props {
  data: FragmentType<typeof BusinessTripReportOtherFieldsFragmentDoc>;
  onChange: () => void;
}

export const Other = ({ data, onChange }: Props): ReactElement => {
  const { otherExpenses, id, dates } = getFragmentData(
    BusinessTripReportOtherFieldsFragmentDoc,
    data,
  );
  const isLongStay =
    !!dates && differenceInDays(new Date(dates.end), new Date(dates.start)) >= LONG_STAY_DAYS;

  if (!otherExpenses?.length) {
    return <AddOtherExpense businessTripId={id} isLongStay={isLongStay} onAdd={onChange} />;
  }

  return (
    <div className="flex flex-col gap-2 mt-5">
      <Table className="border">
        <TableHeader>
          <TableRow>
            <CoreExpenseHeader />
            <TableHead>{t('Description')}</TableHead>
            <TableHead>{t('Deductible Expense')}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {otherExpenses
            .sort((a, b) => {
              // sort by start date (if available, newest top) and then by name
              if (a.date && b.date) {
                return a.date < b.date ? 1 : -1;
              }
              if (a.date) return -1;
              if (b.date) return 1;
              return 0;
            })
            .map(otherExpense => (
              <OtherRow
                data={otherExpense}
                businessTripId={id}
                isLongStay={isLongStay}
                onChange={onChange}
                key={otherExpense.id}
              />
            ))}
          <TableRow>
            <TableCell colSpan={6}>
              <AddOtherExpense businessTripId={id} isLongStay={isLongStay} onAdd={onChange} />
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
};
