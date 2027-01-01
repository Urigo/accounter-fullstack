import type { ReactElement } from 'react';
import { ArrowLeft } from 'lucide-react';
import { graphql } from 'react-relay';
import { Link, useParams } from 'react-router';
import { EmployeeExpenseStatus } from '../../../gql/schema-types.js';
import { t } from '../../../i18n/index.js';
import type { TravellerReportQuery } from '../../../relay/__generated__/TravellerReportQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { ROUTES } from '../../../router/routes.js';
import { SummaryErrors } from '../../common/business-trip-report/parts/summary.js';
import { TravellerReportXlsxButton } from '../../reports/shared/report-xlsx-button.js';
import { PrintableReportPage } from '../../screens/reports/tax-form-print-kit/index.js';
import { Alert, AlertDescription } from '../../ui/alert.js';
import { Button } from '../../ui/button.js';
import { ReportDocument } from './report-document.js';

const travellerReportQuery = graphql`
  query TravellerReportQuery($businessTripId: UUID!) {
    businessTrip(id: $businessTripId) {
      id
      name
      kind
      purpose
      destinationCity
      destination {
        id
        name
      }
      owner {
        id
        name
      }
      stops {
        id
        country {
          id
          name
        }
        city
        fromDate
        toDate
        businessDays
      }
      attendees {
        id
        name
        jobTitle
        travelNumber
        arrivalDate
        departureDate
        privateDays
        summary {
          usdRate
          ceilingIncrease
          errors
          rows {
            type
            quantity
            totalForeignCurrency {
              raw
              currency
            }
            totalLocalCurrency {
              raw
              currency
            }
            taxableForeignCurrency {
              raw
              currency
            }
            taxableLocalCurrency {
              raw
              currency
            }
            maxTaxableForeignCurrency {
              raw
              currency
            }
            excessExpenditure {
              raw
              currency
            }
          }
        }
      }
      flightExpenses {
        id
        date
        amount {
          raw
          currency
        }
        paidAmount {
          raw
          currency
        }
        payedByEmployee
        employee {
          id
          name
        }
        companyCost {
          supplier
          reference
        }
        shares {
          attendee {
            id
          }
          portion
        }
        path
        class
      }
      accommodationExpenses {
        id
        date
        amount {
          raw
          currency
        }
        paidAmount {
          raw
          currency
        }
        payedByEmployee
        employee {
          id
          name
        }
        companyCost {
          supplier
          reference
        }
        shares {
          attendee {
            id
          }
          portion
        }
        country {
          id
          name
        }
        attendeesStay {
          id
          attendee {
            id
          }
          nightsCount
        }
      }
      travelAndSubsistenceExpenses {
        id
        date
        amount {
          raw
          currency
        }
        paidAmount {
          raw
          currency
        }
        payedByEmployee
        employee {
          id
          name
        }
        companyCost {
          supplier
          reference
        }
        shares {
          attendee {
            id
          }
          portion
        }
        expenseType
      }
      carRentalExpenses {
        id
        date
        amount {
          raw
          currency
        }
        paidAmount {
          raw
          currency
        }
        payedByEmployee
        employee {
          id
          name
        }
        companyCost {
          supplier
          reference
        }
        shares {
          attendee {
            id
          }
          portion
        }
        days
        isFuelExpense
      }
      otherExpenses {
        id
        date
        amount {
          raw
          currency
        }
        paidAmount {
          raw
          currency
        }
        payedByEmployee
        employee {
          id
          name
        }
        companyCost {
          supplier
          reference
        }
        shares {
          attendee {
            id
          }
          portion
        }
        description
        educationChildMonths
      }
      employeeExpenses {
        id
        employeeId
        status
      }
    }
  }
`;

/** One traveller's part of a business trip, as the report an accountant files for a trip abroad */
export function TravellerReport(): ReactElement {
  return (
    <RelayProvider>
      <TravellerReportScreen />
    </RelayProvider>
  );
}

function TravellerReportScreen(): ReactElement {
  const { businessTripId = '', attendeeId = '' } = useParams<{
    businessTripId: string;
    attendeeId: string;
  }>();
  const [{ data, fetching, error }] = useSectionQuery<TravellerReportQuery>(
    travellerReportQuery,
    { businessTripId },
    { quiet: true },
  );
  const trip = data?.businessTrip;
  const traveller = trip?.attendees.find(({ id }) => id === attendeeId);
  const errors = traveller?.summary.errors ?? [];
  const waiting = (trip?.employeeExpenses ?? []).filter(
    ({ employeeId, status }) =>
      employeeId === attendeeId && status === EmployeeExpenseStatus.Submitted,
  ).length;

  return (
    <PrintableReportPage
      title={t('Report of a trip abroad')}
      description={t('What one traveller spent and how much of it is recognised for tax')}
      printFileName={[trip?.name, traveller?.name].filter(Boolean).join(' ')}
      ready={!!traveller}
      fetching={fetching}
      error={error}
      errorCount={errors.length}
      controls={
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button asChild variant="outline" size="sm">
            <Link to={ROUTES.BUSINESS_TRIPS.DETAIL(businessTripId)}>
              <ArrowLeft className="size-4 rtl:rotate-180" />
              {t('Back to the trip')}
            </Link>
          </Button>
          {traveller && (
            <TravellerReportXlsxButton businessTripId={businessTripId} attendeeId={attendeeId} />
          )}
          {trip &&
            trip.attendees.length > 1 &&
            trip.attendees.map(({ id, name }) => (
              <Button
                key={id}
                asChild
                variant={id === attendeeId ? 'secondary' : 'ghost'}
                size="sm"
              >
                <Link
                  replace
                  to={ROUTES.BUSINESS_TRIPS.TRAVELLER_REPORT(businessTripId, id)}
                  aria-current={id === attendeeId ? 'page' : undefined}
                >
                  {name}
                </Link>
              </Button>
            ))}
        </div>
      }
    >
      {trip && traveller && (
        <>
          <div className="flex flex-col gap-3 empty:hidden print:hidden">
            <SummaryErrors errors={errors} />
            {waiting > 0 && (
              <Alert>
                <AlertDescription>
                  {waiting === 1
                    ? t('1 expense of this traveller waits for approval and is not in the report.')
                    : t(
                        '{count} expenses of this traveller wait for approval and are not in the report.',
                        { count: waiting },
                      )}
                </AlertDescription>
              </Alert>
            )}
          </div>
          <ReportDocument trip={trip} traveller={traveller} />
        </>
      )}
      {trip && !traveller && (
        <Alert>
          <AlertDescription>{t('This person is not a traveller of the trip.')}</AlertDescription>
        </Alert>
      )}
    </PrintableReportPage>
  );
}
