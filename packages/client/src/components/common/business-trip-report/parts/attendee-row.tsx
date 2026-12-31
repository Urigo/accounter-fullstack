import { useState, type ReactElement } from 'react';
import { Edit, FileText, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { ROUTES } from '@/router/routes.js';
import { BusinessTripReportAttendeeRowFieldsFragmentDoc } from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import { BusinessTripSummaryCategories } from '../../../../gql/schema-types.js';
import { privateDaysLabel } from '../../../../helpers/business-trips.js';
import { formatTimelessDate } from '../../../../helpers/dates.js';
import { t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import { Button } from '../../../ui/button.js';
import { Card } from '../../../ui/card.js';
import { TableCell, TableRow } from '../../../ui/table.js';
import { ToggleExpansionButton, Tooltip } from '../../index.js';
import { AttendeeDialog } from '../buttons/attendee-dialog.js';
import { DeleteAttendee } from '../buttons/delete-attendee.js';
import { AccommodationsTable } from './accommodations-table.js';
import { FlightsTable } from './flights-table.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment BusinessTripReportAttendeeRowFields on BusinessTripAttendee {
    id
    name
    arrivalDate
    departureDate
    jobTitle
    privateDays
    travelNumber
    flights {
      id
      ...BusinessTripReportFlightsTableFields
    }
    accommodations {
      id
      ...BusinessTripReportAccommodationsTableFields
    }
    ... on BusinessTripAttendee @defer {
      summary {
        rows {
          type
          totalLocalCurrency {
            formatted
          }
          excessExpenditure {
            formatted
          }
        }
        errors
      }
    }
  }
`;

interface Props {
  data: FragmentType<typeof BusinessTripReportAttendeeRowFieldsFragmentDoc>;
  businessTripId: string;
  onChange: () => void;
}

export const AttendeeRow = ({ data, businessTripId, onChange }: Props): ReactElement => {
  const attendee = getFragmentData(BusinessTripReportAttendeeRowFieldsFragmentDoc, data);
  const [isEditing, setIsEditing] = useState(false);
  const [isExtended, setIsExtended] = useState(false);
  const { summary } = attendee;
  const total = summary?.rows.find(row => row.type === BusinessTripSummaryCategories.Total);

  return (
    <>
      <TableRow>
        <TableCell>
          <div>{attendee.name}</div>
          {attendee.jobTitle && <div className="text-hc-fg-2 text-sm">{attendee.jobTitle}</div>}
        </TableCell>
        <TableCell>{attendee.travelNumber && <bdi>{attendee.travelNumber}</bdi>}</TableCell>
        <TableCell>
          {attendee.arrivalDate ? (
            <bdi>{formatTimelessDate(attendee.arrivalDate)}</bdi>
          ) : (
            <span className="text-red-500">{t('Missing')}</span>
          )}
        </TableCell>
        <TableCell>
          {attendee.departureDate ? (
            <bdi>{formatTimelessDate(attendee.departureDate)}</bdi>
          ) : (
            <span className="text-red-500">{t('Missing')}</span>
          )}
          {attendee.privateDays > 0 && (
            <div className="text-hc-fg-2 text-sm">{privateDaysLabel(attendee.privateDays)}</div>
          )}
        </TableCell>
        <TableCell className="text-end tabular-nums rtl:text-start">
          <bdi dir="ltr">{total?.totalLocalCurrency?.formatted}</bdi>
        </TableCell>
        <TableCell className="text-end tabular-nums rtl:text-start">
          <div className="inline-flex items-center gap-1.5">
            {!!summary?.errors?.length && (
              <Tooltip
                asChild
                content={
                  <ul className="max-w-80">
                    {summary.errors.map(error => (
                      <li key={error}>{serverText(error)}</li>
                    ))}
                  </ul>
                }
              >
                <TriangleAlert
                  className="size-4 text-orange-600"
                  role="img"
                  aria-label={t('The amounts of this traveller are not complete')}
                />
              </Tooltip>
            )}
            <bdi dir="ltr">{total?.excessExpenditure?.formatted}</bdi>
          </div>
        </TableCell>
        <TableCell>
          <div className="flex items-center gap-2">
            <Tooltip asChild content={t('Report of this traveller')}>
              <Button asChild variant="outline" size="icon" className="size-7.5">
                <Link
                  to={ROUTES.BUSINESS_TRIPS.TRAVELLER_REPORT(businessTripId, attendee.id)}
                  aria-label={t('Report of this traveller')}
                  onClick={event => event.stopPropagation()}
                >
                  <FileText className="size-5" />
                </Link>
              </Button>
            </Tooltip>
            <Tooltip asChild content={t('Edit')}>
              <Button
                variant="outline"
                size="icon"
                className="size-7.5"
                aria-label={t('Edit')}
                onClick={event => {
                  event.stopPropagation();
                  setIsEditing(true);
                }}
              >
                <Edit className="size-5" />
              </Button>
            </Tooltip>
            <DeleteAttendee
              businessTripId={businessTripId}
              attendeeId={attendee.id}
              onDelete={onChange}
            />
            <ToggleExpansionButton toggleExpansion={setIsExtended} isExpanded={isExtended} />
          </div>
          {isEditing && (
            <AttendeeDialog
              businessTripId={businessTripId}
              attendee={attendee}
              onClose={() => setIsEditing(false)}
              onSaved={onChange}
            />
          )}
        </TableCell>
      </TableRow>
      {isExtended && (
        <TableRow>
          <TableCell colSpan={ATTENDEE_COLUMNS}>
            {/* Mantine's `Card shadow="sm" withBorder` carried its own 16px padding; shadcn's has
                none. The radius and shadow are the house Card's now, so this panel matches the
                app's other cards rather than Mantine's 4px corners. */}
            <Card className="p-4">
              <div className="flex flex-col gap-2">
                {attendee.flights && (
                  <>
                    <div>{t('Flights:')}</div>
                    <FlightsTable
                      businessTripId={businessTripId}
                      attendees={[]}
                      expenses={attendee.flights}
                    />
                  </>
                )}
                {attendee.accommodations && (
                  <>
                    <div>{t('Accommodations:')}</div>
                    <AccommodationsTable
                      businessTripId={businessTripId}
                      expenses={attendee.accommodations}
                    />
                  </>
                )}
              </div>
            </Card>
          </TableCell>
        </TableRow>
      )}
    </>
  );
};

/** Name, trip number, two dates, two amounts and the actions */
export const ATTENDEE_COLUMNS = 7;
