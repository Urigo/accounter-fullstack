import type { ReactElement } from 'react';
import { BusinessTripReportAttendeesFieldsFragmentDoc } from '../../../../gql/graphql.js';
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
import { AddAttendee } from '../buttons/add-attendee.js';
import { ATTENDEE_COLUMNS, AttendeeRow } from './attendee-row.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment BusinessTripReportAttendeesFields on BusinessTrip {
    id
    dates {
      start
      end
    }
    attendees {
      id
      name
      ...BusinessTripReportAttendeeRowFields
    }
  }
`;

interface Props {
  data: FragmentType<typeof BusinessTripReportAttendeesFieldsFragmentDoc>;
  onChange: () => void;
}

export const Attendees = ({ data, onChange }: Props): ReactElement => {
  const { attendees, id, dates } = getFragmentData(
    BusinessTripReportAttendeesFieldsFragmentDoc,
    data,
  );

  if (!attendees?.length) {
    return <AddAttendee businessTripId={id} onAdd={onChange} />;
  }

  return (
    <div className="flex flex-col gap-2 mt-5">
      <Table className="border">
        <TableHeader>
          <TableRow>
            <TableHead>{t('Name')}</TableHead>
            <TableHead>{t('Number of the trip')}</TableHead>
            <TableHead>{t('First day')}</TableHead>
            <TableHead>{t('Last day')}</TableHead>
            <TableHead className="text-end rtl:text-start">{t('Cost')}</TableHead>
            <TableHead className="text-end rtl:text-start">{t('Excess expenses')}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {attendees
            .toSorted((a, b) => (a.name.toLocaleLowerCase() > b.name.toLocaleLowerCase() ? 1 : -1))
            .map(attendee => (
              <AttendeeRow
                data={attendee}
                businessTripId={id}
                onChange={onChange}
                key={attendee.id}
              />
            ))}
          <TableRow>
            <TableCell colSpan={ATTENDEE_COLUMNS}>
              <AddAttendee
                businessTripId={id}
                tripDates={{ from: dates?.start ?? null, to: dates?.end ?? null }}
                onAdd={onChange}
              />
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
};
