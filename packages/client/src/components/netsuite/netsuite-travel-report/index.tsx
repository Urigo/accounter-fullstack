import { useMemo, type ReactElement } from 'react';
import { Send, TriangleAlert } from 'lucide-react';
import { graphql } from 'react-relay';
import { Link, useSearchParams } from 'react-router';
import { NetSuiteSyncState } from '../../../gql/schema-types.js';
import { useSendExcessToNetSuite } from '../../../hooks/use-netsuite-expenses.js';
import { t } from '../../../i18n/index.js';
import { serverText } from '../../../i18n/server-text.js';
import type { NetsuiteTravelReportQuery } from '../../../relay/__generated__/NetsuiteTravelReportQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { ROUTES } from '../../../router/routes.js';
import { LoadErrorAlert } from '../../common/load-error-alert.js';
import { formatDates } from '../../employee-expenses/labels.js';
import { TravelReportXlsxButton } from '../../reports/shared/report-xlsx-button.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Alert, AlertDescription } from '../../ui/alert.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '../../ui/empty.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Switch } from '../../ui/switch.js';
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs.js';
import { formatNetSuiteAmount } from '../amounts.js';
import { NetSuitePage } from '../netsuite-page.js';
import { NetSuiteState } from '../netsuite-parts.js';
import { readTravelReportFilters, TRAVEL_REPORT_PARAMS, travelReportVariables } from './filters.js';
import {
  describeTrips,
  groupLines,
  type GroupedBy,
  type LineGroup,
  type ReportTrip,
} from './group-lines.js';
import { LinesTable } from './lines-table.js';
import { TripCharge, type ChargedCompany } from './trip-charge.js';

const netsuiteTravelReportQuery = graphql`
  query NetsuiteTravelReportQuery(
    $fromDate: TimelessDate!
    $toDate: TimelessDate!
    $wholeTrips: Boolean
  ) {
    netSuiteTravelReport(fromDate: $fromDate, toDate: $toDate, wholeTrips: $wholeTrips) {
      id
      trips {
        id
        name
        employeeName
        destination
        fromDate
        toDate
        comments
        businessTripId
        travellerId
        excess {
          raw
          currency
          formatted
        }
        excessProblem
        excessDocument {
          id
          number
          syncState
          error
          netSuiteUrl
          total {
            raw
          }
        }
        chargeDocument {
          id
          number
          syncState
          error
          netSuiteUrl
          chargedCompanyId
          chargedCompanyName
        }
        isChargeOutdated
      }
      events {
        name
        tripIds
      }
      lines {
        id
        tripId
        employeeName
        isMissingTrip
        transactionType
        transactionNumber
        date
        entityName
        accountNumber
        accountName
        memo
        debit
        credit
        booksCurrency
        amount
        currency
        exchangeRate
        netSuiteUrl
      }
    }
    netSuiteSettings {
      id
      groupCompanies {
        id
        name
        receivableAccountId
        payableAccountId
      }
    }
  }
`;

function NetSuiteTravelReportScreen(): ReactElement {
  const [params, setParams] = useSearchParams();
  const filters = readTravelReportFilters(params);
  const [{ data, fetching, error }, refresh] = useSectionQuery<NetsuiteTravelReportQuery>(
    netsuiteTravelReportQuery,
    travelReportVariables(filters),
    { quiet: true, keepPreviousData: true },
  );
  const report = data?.netSuiteTravelReport;
  const groups = useMemo(
    () => (report ? groupLines(report, filters.by) : []),
    [report, filters.by],
  );
  const tripNames = useMemo(
    () => new Map(report?.trips.map(({ id, name }) => [id, name])),
    [report],
  );
  const companies = useMemo(
    () =>
      (data?.netSuiteSettings?.groupCompanies ?? []).filter(
        company => company.receivableAccountId && company.payableAccountId,
      ),
    [data],
  );
  const missing = report?.lines.filter(({ isMissingTrip }) => isMissingTrip).length ?? 0;

  function setFilter(name: string, value: string | null): void {
    setParams(
      current => {
        const next = new URLSearchParams(current);
        if (value) {
          next.set(name, value);
        } else {
          next.delete(name);
        }
        return next;
      },
      { replace: true },
    );
  }

  return (
    <NetSuitePage
      title={t('Travel report')}
      description={t(
        'What trips cost by the NetSuite books, to go through before the excess expenses of the year are reported.',
      )}
      headerActions={
        <TravelReportXlsxButton
          fromDate={filters.fromDate}
          toDate={filters.toDate}
          wholeTrips={filters.wholeTrips}
        />
      }
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="report-from">{t('From')}</Label>
          <Input
            id="report-from"
            type="date"
            className="w-40"
            value={filters.fromDate}
            max={filters.toDate}
            onChange={event => setFilter(TRAVEL_REPORT_PARAMS.from, event.target.value || null)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="report-to">{t('To')}</Label>
          <Input
            id="report-to"
            type="date"
            className="w-40"
            value={filters.toDate}
            min={filters.fromDate}
            onChange={event => setFilter(TRAVEL_REPORT_PARAMS.to, event.target.value || null)}
          />
        </div>
        <Tabs
          value={filters.by}
          onValueChange={value =>
            setFilter(TRAVEL_REPORT_PARAMS.by, (value as GroupedBy) === 'trip' ? null : value)
          }
        >
          <TabsList>
            <TabsTrigger value="trip">{t('By trip')}</TabsTrigger>
            <TabsTrigger value="event">{t('By event')}</TabsTrigger>
            <TabsTrigger value="employee">{t('By employee')}</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex h-9 items-center gap-2">
          <Switch
            id="report-whole"
            checked={filters.wholeTrips}
            onCheckedChange={value => setFilter(TRAVEL_REPORT_PARAMS.whole, value ? null : 'no')}
          />
          <Label htmlFor="report-whole">
            {t('Trips that ended in these dates, with all they cost')}
          </Label>
        </div>
      </div>
      <LoadErrorAlert error={error} title={t('Could not read the report from NetSuite')} />
      {fetching && !data && (
        <div className="flex justify-center">
          <AccounterBarSpinner />
        </div>
      )}
      {missing > 0 && (
        <Alert className="border-amber-300 bg-amber-50">
          <TriangleAlert className="size-4" />
          <AlertDescription>
            {missing === 1
              ? t('1 cost is on an account of trips, but no trip was chosen for it in NetSuite.')
              : t(
                  '{count} costs are on accounts of trips, but no trip was chosen for them in NetSuite.',
                  { count: missing },
                )}
          </AlertDescription>
        </Alert>
      )}
      {report && groups.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{t('No trips in these dates')}</EmptyTitle>
            <EmptyDescription>
              {t(
                'A trip shows here once it has a Travel Record in NetSuite, or once Accounter sent one there.',
              )}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {groups.map(group => (
        <GroupCard
          key={group.key ?? 'none'}
          group={group}
          by={filters.by}
          tripNames={tripNames}
          allTrips={report?.trips ?? []}
          companies={companies}
          onChanged={() => void refresh()}
        />
      ))}
    </NetSuitePage>
  );
}

function GroupCard({
  group,
  by,
  tripNames,
  allTrips,
  companies,
  onChanged,
}: {
  group: LineGroup;
  by: GroupedBy;
  tripNames: ReadonlyMap<string, string>;
  /** All the trips of the report, to know who else was on the same one */
  allTrips: readonly ReportTrip[];
  /** The companies of the group that can be charged */
  companies: readonly ChargedCompany[];
  onChanged: () => void;
}): ReactElement {
  const { trips } = group;
  const { employees, destinations, fromDate, toDate } = describeTrips(trips);
  // an event says what it was for in its name
  const comments = by === 'trip' ? trips[0]?.comments : null;
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <CardTitle>
              {group.name ? (
                <bdi>{group.name}</bdi>
              ) : by === 'employee' ? (
                t('NetSuite does not say whose')
              ) : (
                t('No trip was chosen')
              )}
            </CardTitle>
            {trips.length > 0 && (
              <CardDescription className="flex flex-wrap gap-x-3 gap-y-1">
                {[employees, destinations].filter(Boolean).map(text => (
                  <span key={text} dir="auto">
                    {text}
                  </span>
                ))}
                {(fromDate || toDate) && <bdi>{formatDates(fromDate, toDate)}</bdi>}
                {comments && <span dir="auto">{comments}</span>}
              </CardDescription>
            )}
          </div>
          {trips.length === 1 && (
            <TripSide
              trip={trips[0]!}
              companions={companionsOf(trips[0]!, allTrips)}
              companies={companies}
              onChanged={onChanged}
            />
          )}
          {trips.length > 1 && <EventExcess trips={trips} />}
        </div>
      </CardHeader>
      <CardContent>
        {group.lines.length > 0 ? (
          <LinesTable group={group} tripNames={by === 'trip' ? undefined : tripNames} />
        ) : (
          <p className="text-sm text-hc-fg-2">
            {t('Nothing was booked for this trip in these dates.')}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/** What of the trips of an event is above the tax ceilings, together. Each is booked on its own. */
function EventExcess({ trips }: { trips: readonly ReportTrip[] }): ReactElement {
  const known = trips.flatMap(({ excess }) => (excess ? [excess] : []));
  const unknown = trips.length - known.length;
  return (
    <div className="max-w-80 space-y-1 text-sm sm:text-end">
      <p className="text-hc-fg-2">
        {t('Excess expenses of {count} trips', { count: trips.length })}
      </p>
      {known.length > 0 && (
        <p className="font-semibold">
          <bdi dir="ltr">
            {formatNetSuiteAmount(
              known.reduce((sum, { raw }) => sum + raw, 0),
              known[0]!.currency,
            )}
          </bdi>
        </p>
      )}
      {unknown > 0 && (
        <p className="text-amber-800">
          {unknown === 1
            ? t('Without 1 trip that is not worked out yet')
            : t('Without {count} trips that are not worked out yet', { count: unknown })}
        </p>
      )}
    </div>
  );
}

/** The others who were on the same trip in Accounter */
function companionsOf(trip: ReportTrip, trips: readonly ReportTrip[]): ReportTrip[] {
  return trips.filter(
    ({ id, businessTripId }) =>
      id !== trip.id && !!businessTripId && businessTripId === trip.businessTripId,
  );
}

/**
 * What of the trip is above the tax ceilings, or what is missing to know it, and which company of
 * the group bears its costs.
 */
function TripSide({
  trip,
  companions,
  companies,
  onChanged,
}: {
  trip: ReportTrip;
  companions: readonly ReportTrip[];
  companies: readonly ChargedCompany[];
  onChanged: () => void;
}): ReactElement {
  if (!trip.businessTripId) {
    return (
      <p className="max-w-72 text-sm text-hc-fg-2">
        {t('Not in Accounter yet: bring it in to see its excess expenses.')}
      </p>
    );
  }
  return (
    <div className="max-w-80 space-y-1 text-sm sm:text-end">
      <p className="text-hc-fg-2">{t('Excess expenses of the whole trip')}</p>
      {trip.excess ? (
        <>
          <p className="font-semibold">
            <bdi dir="ltr">{trip.excess.formatted}</bdi>
          </p>
          <ExcessInNetSuite
            businessTripId={trip.businessTripId}
            excess={trip.excess.raw}
            document={trip.excessDocument}
            onChanged={onChanged}
          />
        </>
      ) : (
        <p className="text-amber-800">
          {trip.excessProblem ? serverText(trip.excessProblem) : t('Not worked out yet')}
        </p>
      )}
      <TripCharge trip={trip} companions={companions} companies={companies} onChanged={onChanged} />
      <p>
        <Link
          to={ROUTES.BUSINESS_TRIPS.DETAIL(trip.businessTripId)}
          className="text-blue-700 hover:underline"
        >
          {t('Open the trip')}
        </Link>
      </p>
    </div>
  );
}

/** The journal entry that moves the excess to its own account, or the button that makes one. */
function ExcessInNetSuite({
  businessTripId,
  excess,
  document,
  onChanged,
}: {
  businessTripId: string;
  excess: number;
  document: ReportTrip['excessDocument'];
  onChanged: () => void;
}): ReactElement | null {
  const { fetching, sendExcessToNetSuite } = useSendExcessToNetSuite();
  const isSent = document?.syncState === NetSuiteSyncState.Synced;
  const isChanged = isSent && Math.abs((document.total?.raw ?? 0) - excess) >= 0.01;
  if (excess === 0 && !document) {
    return null;
  }
  return (
    <>
      {isSent && (
        <p className="flex justify-end gap-2">
          {t('Booked in NetSuite')}
          <NetSuiteState document={document} />
        </p>
      )}
      {isChanged && <p className="text-amber-800">{t('It changed since it was sent.')}</p>}
      {document?.error && <p className="text-red-800">{serverText(document.error)}</p>}
      {(!isSent || isChanged) && (
        <Button
          variant="outline"
          size="sm"
          disabled={fetching}
          onClick={async () => {
            if (await sendExcessToNetSuite(businessTripId)) {
              onChanged();
            }
          }}
        >
          <Send className="size-4 rtl:-scale-x-100" />
          {document ? t('Send again') : t('Book it in NetSuite')}
        </Button>
      )}
    </>
  );
}

/** What the NetSuite books say about every trip, for the owner and the bookkeeper. */
export function NetSuiteTravelReport(): ReactElement {
  return (
    <RelayProvider>
      <NetSuiteTravelReportScreen />
    </RelayProvider>
  );
}
