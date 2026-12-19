import type { ReactElement } from 'react';
import { BusinessTripReportAccommodationsTableFieldsFragmentDoc } from '../../../../gql/graphql.js';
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
import { AddAccommodationExpense } from '../buttons/add-accommodation-expense.js';
import { AccommodationsRow } from './accommodations-row.js';
import { CoreExpenseHeader } from './core-expense-row.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment BusinessTripReportAccommodationsTableFields on BusinessTripAccommodationExpense {
    id
    date
    ...BusinessTripReportAccommodationsRowFields
  }
`;

interface Props {
  businessTripId: string;
  expenses: FragmentType<typeof BusinessTripReportAccommodationsTableFieldsFragmentDoc>[];
  onChange?: () => void;
}

export const AccommodationsTable = ({
  businessTripId,
  expenses,
  onChange,
}: Props): ReactElement => {
  if (!expenses?.length) {
    return onChange ? (
      <AddAccommodationExpense businessTripId={businessTripId} onAdd={onChange} />
    ) : (
      // eslint-disable-next-line react/jsx-no-useless-fragment
      <></>
    );
  }

  const accommodationExpenses = expenses.map(expense =>
    getFragmentData(BusinessTripReportAccommodationsTableFieldsFragmentDoc, expense),
  );

  return (
    <div className="flex flex-col gap-2 mt-5">
      <Table className="border">
        <TableHeader>
          <TableRow>
            <CoreExpenseHeader />
            <TableHead>{t('Location')}</TableHead>
            <TableHead>{t('Nights')}</TableHead>
            <TableHead>{t('Attendees Stay')}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {accommodationExpenses
            .sort((a, b) => {
              // sort by start date (if available, newest top) and then by name
              if (a.date && b.date) {
                return a.date < b.date ? 1 : -1;
              }
              if (a.date) return -1;
              if (b.date) return 1;
              return 0;
            })
            .map(accommodationExpense => (
              <AccommodationsRow
                data={accommodationExpense}
                businessTripId={businessTripId}
                onChange={onChange}
                key={accommodationExpense.id}
              />
            ))}
          {onChange && (
            <TableRow>
              <TableCell colSpan={6}>
                <AddAccommodationExpense businessTripId={businessTripId} onAdd={onChange} />
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
};
