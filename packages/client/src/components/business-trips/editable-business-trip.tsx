import type { ReactElement } from 'react';
import { useQuery } from 'urql';
import { EditableBusinessTripDocument } from '../../gql/graphql.js';
import { useLastAnswer } from '../../hooks/use-last-answer.js';
import { t } from '../../i18n/index.js';
import { Accommodations } from '../common/business-trip-report/parts/accommodations.js';
import { Attendees } from '../common/business-trip-report/parts/attendees.js';
import { CarRental } from '../common/business-trip-report/parts/car-rental.js';
import { Flights } from '../common/business-trip-report/parts/flights.js';
import { Other } from '../common/business-trip-report/parts/other.js';
import { ReportHeader } from '../common/business-trip-report/parts/report-header.js';
import { Summary } from '../common/business-trip-report/parts/summary.js';
import { TravelAndSubsistence } from '../common/business-trip-report/parts/travel-and-subsistence.js';
import { UncategorizedTransactions } from '../common/business-trip-report/parts/uncategorized-transactions.js';
import { LoadErrorAlert } from '../common/load-error-alert.js';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../ui/accordion.js';
import { AccounterBarSpinner } from '../ui/accounter-spinner.js';
import { Card } from '../ui/card.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query EditableBusinessTrip($businessTripId: UUID!) {
    businessTrip(id: $businessTripId) {
      id
      ...BusinessTripReportHeaderFields
      ...BusinessTripReportAttendeesFields
      ...BusinessTripUncategorizedTransactionsFields
      ...BusinessTripReportFlightsFields
      ...BusinessTripReportAccommodationsFields
      ...BusinessTripReportTravelAndSubsistenceFields
      ...BusinessTripReportCarRentalFields
      ...BusinessTripReportOtherFields
      ...BusinessTripReportSummaryFields
      ... on BusinessTrip {
        uncategorizedTransactions {
          transaction {
            id
          }
        }
      }
    }
  }
`;

interface Props {
  tripId: string;
  isExtended?: boolean;
  /** Something was saved, for whoever shows this trip's name, dates or travellers around it */
  onChange?: () => void;
}

export function EditableBusinessTrip({
  tripId,
  isExtended = false,
  onChange,
}: Props): ReactElement {
  const [{ data, error }, fetchUpdatedBusinessTrip] = useQuery({
    query: EditableBusinessTripDocument,
    variables: {
      businessTripId: tripId,
    },
  });
  const lastTrip = useLastAnswer(data, error)?.businessTrip;
  const trip = lastTrip?.id === tripId ? lastTrip : undefined;

  const onChangeDo = (): void => {
    fetchUpdatedBusinessTrip();
    onChange?.();
  };

  return (
    <Card className="p-4">
      <LoadErrorAlert error={error} title={t('Could not load the trip')} />
      {trip ? (
        <>
          <ReportHeader data={trip} onChange={onChangeDo} canEdit />
          <Accordion className="w-full" type="multiple">
            <AccordionItem value="attendees">
              <AccordionTrigger>{t('Attendees')}</AccordionTrigger>
              <AccordionContent>
                <Attendees data={trip} onChange={onChangeDo} />
              </AccordionContent>
            </AccordionItem>

            {isExtended && (
              <AccordionItem value="uncategorized-transactions">
                <AccordionTrigger disabled={!trip.uncategorizedTransactions?.length}>
                  {t('Uncategorized Transactions')}
                </AccordionTrigger>
                <AccordionContent>
                  <UncategorizedTransactions data={trip} onChange={onChangeDo} />
                </AccordionContent>
              </AccordionItem>
            )}

            <AccordionItem value="flights">
              <AccordionTrigger>{t('Flights')}</AccordionTrigger>
              <AccordionContent>
                <Flights data={trip} onChange={onChangeDo} />
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="accommodations">
              <AccordionTrigger>{t('Accommodations')}</AccordionTrigger>
              <AccordionContent>
                <Accommodations data={trip} onChange={onChangeDo} />
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="travelAndSubsistence">
              <AccordionTrigger>{t('Travel & Subsistence')}</AccordionTrigger>
              <AccordionContent>
                <TravelAndSubsistence data={trip} onChange={onChangeDo} />
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="other">
              <AccordionTrigger>{t('Other')}</AccordionTrigger>
              <AccordionContent>
                <Other data={trip} onChange={onChangeDo} />
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="carRental">
              <AccordionTrigger>{t('Car Rental')}</AccordionTrigger>
              <AccordionContent>
                <CarRental data={trip} onChange={onChangeDo} />
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="summary">
              <AccordionTrigger>{t('Summary')}</AccordionTrigger>
              <AccordionContent>
                <Summary data={trip} />
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </>
      ) : (
        !error && <AccounterBarSpinner className="self-center" />
      )}
    </Card>
  );
}
