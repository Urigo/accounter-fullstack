import { useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from 'urql';
import { BusinessTripsScreenDocument } from '../../gql/graphql.js';
import { useLastAnswer } from '../../hooks/use-last-answer.js';
import { t } from '../../i18n/index.js';
import { FiltersContext } from '../../providers/filters-context.js';
import { InsertBusinessTripModal, PrintToPdfButton, Tooltip } from '../common/index.js';
import { ComboBox } from '../common/inputs/combo-box.js';
import { LoadErrorAlert } from '../common/load-error-alert.js';
import { PageLayout } from '../layout/page-layout.js';
import { Accordion } from '../ui/accordion.js';
import { AccounterBarSpinner } from '../ui/accounter-spinner.js';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '../ui/empty.js';
import { Label } from '../ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.js';
import { Switch } from '../ui/switch.js';
import { BusinessTripsRow } from './business-trips-row.js';
import { readTripsFilters, shownTrips, travellersOf, TRIPS_PARAMS, tripYears } from './filters.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query BusinessTripsScreen {
    allBusinessTrips {
      id
      name
      dates {
        start
        end
      }
      attendees {
        id
        name
      }
      ...BusinessTripsRowFields
    }
  }
`;

const ALL_YEARS = 'all';

export const BusinessTrips = (): ReactElement => {
  const { setFiltersContext } = useContext(FiltersContext);
  const [shouldValidate, setShouldValidate] = useState(false);
  const [{ data, fetching, error }, readAgain] = useQuery({
    query: BusinessTripsScreenDocument,
  });
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => readTripsFilters(searchParams), [searchParams]);
  const allTrips = useLastAnswer(data, error)?.allBusinessTrips;
  const businessTrips = useMemo(() => shownTrips(allTrips ?? [], filters), [allTrips, filters]);
  const years = useMemo(() => tripYears(allTrips ?? []), [allTrips]);
  const travellers = useMemo(() => travellersOf(allTrips ?? []), [allTrips]);

  const setFilter = (param: string, value: string | null): void =>
    setSearchParams(
      params => {
        if (value) {
          params.set(param, value);
        } else {
          params.delete(param);
        }
        return params;
      },
      { replace: true },
    );

  const [openedTrips, setOpenedTrips] = useState<string[]>([]);

  useEffect(() => {
    setFiltersContext(
      <div className="flex flex-row gap-x-5">
        <InsertBusinessTripModal />
        <Tooltip content={t('Toggle business trips validation')}>
          <div className="flex flex-row items-center gap-x-2">
            <Switch
              checked={shouldValidate ?? false}
              onCheckedChange={(checked): void => setShouldValidate(checked)}
            />
            <span className="text-sm text-gray-500">{t('Validate')}</span>
          </div>
        </Tooltip>
        <PrintToPdfButton filename="business_trips" />
      </div>,
    );
  }, [data, fetching, setFiltersContext, shouldValidate]);

  return (
    <PageLayout title={t('Business Trips')} description={t('Manage business trips')}>
      {!allTrips && fetching ? (
        <AccounterBarSpinner className="self-center" />
      ) : (
        <>
          <LoadErrorAlert error={error} title={t('Could not load the business trips')} />
          {(allTrips?.length ?? 0) > 0 && (
            <div className="flex flex-wrap items-end gap-3 pb-3 print:hidden">
              <div className="w-60">
                <ComboBox
                  label={t('Traveller')}
                  placeholder={t('All travellers')}
                  data={travellers}
                  value={filters.travellerId}
                  onChange={travellerId => setFilter(TRIPS_PARAMS.traveller, travellerId)}
                  clearable
                  clearLabel={t('All travellers')}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="trips-year">{t('Year')}</Label>
                <Select
                  value={filters.year ?? ALL_YEARS}
                  onValueChange={year =>
                    setFilter(TRIPS_PARAMS.year, year === ALL_YEARS ? null : year)
                  }
                >
                  <SelectTrigger id="trips-year" className="w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_YEARS}>{t('All years')}</SelectItem>
                    {years.map(year => (
                      <SelectItem key={year} value={year}>
                        {year}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
          {allTrips?.length === 0 && (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{t('No business trips yet')}</EmptyTitle>
                <EmptyDescription>
                  {t(
                    'Add one with the button at the bottom of the page. Employees who send their expenses can open their own trips.',
                  )}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          {businessTrips.length === 0 && (allTrips?.length ?? 0) > 0 && (
            <p className="py-6 text-sm text-gray-500">{t('No trip matches these filters.')}</p>
          )}
          <Accordion
            className="w-full"
            type="multiple"
            value={openedTrips}
            onValueChange={setOpenedTrips}
          >
            {businessTrips.map(businessTrip => (
              <BusinessTripsRow
                key={businessTrip.id}
                data={businessTrip}
                shouldValidate={shouldValidate}
                isOpened={openedTrips.includes(businessTrip.id)}
                onChange={readAgain}
              />
            ))}
          </Accordion>
        </>
      )}
    </PageLayout>
  );
};
