import { type ReactElement } from 'react';
import { Info } from 'lucide-react';
import { ChargeMatchQueueMode, ChargeMatchQueueSortBy } from '../../gql/graphql.js';
import type { TimelessDateString } from '../../helpers/dates.js';
import { useGetBusinesses } from '../../hooks/use-get-businesses.js';
import { t } from '../../i18n/index.js';
import { ComboBox } from '../common/index.js';
import { Alert, AlertDescription } from '../ui/alert.js';
import { Input } from '../ui/input.js';
import { Label } from '../ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.js';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs.js';

export type ChargeMatchingFilters = {
  businessId: string | null;
  fromDate: TimelessDateString | null;
  toDate: TimelessDateString | null;
  mode: ChargeMatchQueueMode | null;
  sortBy: ChargeMatchQueueSortBy;
};

export const DEFAULT_CHARGE_MATCHING_FILTERS: ChargeMatchingFilters = {
  businessId: null,
  fromDate: null,
  toDate: null,
  mode: null,
  sortBy: ChargeMatchQueueSortBy.ByDate,
};

/** URL query-param keys owned by the charge-matching filters. */
export const CHARGE_MATCHING_FILTER_KEYS = [
  'mode',
  'fromDate',
  'toDate',
  'businessId',
  'sortBy',
] as const;

const MODE_VALUES = Object.values(ChargeMatchQueueMode);
const SORT_BY_VALUES = Object.values(ChargeMatchQueueSortBy);

/**
 * Read the charge-matching filters from URL query params so the selection
 * survives a page refresh. Unknown or missing values fall back to the defaults.
 */
export function parseChargeMatchingFilters(params: URLSearchParams): ChargeMatchingFilters {
  const modeParam = params.get('mode');
  const mode = MODE_VALUES.includes(modeParam as ChargeMatchQueueMode)
    ? (modeParam as ChargeMatchQueueMode)
    : DEFAULT_CHARGE_MATCHING_FILTERS.mode;

  const sortByParam = params.get('sortBy');
  const sortBy = SORT_BY_VALUES.includes(sortByParam as ChargeMatchQueueSortBy)
    ? (sortByParam as ChargeMatchQueueSortBy)
    : DEFAULT_CHARGE_MATCHING_FILTERS.sortBy;

  return {
    businessId: params.get('businessId') || null,
    fromDate: (params.get('fromDate') as TimelessDateString) || null,
    toDate: (params.get('toDate') as TimelessDateString) || null,
    mode,
    sortBy,
  };
}

/**
 * Serialize the filters into a flat query-param map, omitting empty values and
 * defaults so the URL stays clean when nothing meaningful is selected.
 */
export function chargeMatchingFiltersToSearchParams(
  filters: ChargeMatchingFilters,
): Record<string, string> {
  const params: Record<string, string> = {};
  if (filters.mode) {
    params.mode = filters.mode;
  }
  if (filters.fromDate) {
    params.fromDate = filters.fromDate;
  }
  if (filters.toDate) {
    params.toDate = filters.toDate;
  }
  if (filters.businessId) {
    params.businessId = filters.businessId;
  }
  if (filters.sortBy !== DEFAULT_CHARGE_MATCHING_FILTERS.sortBy) {
    params.sortBy = filters.sortBy;
  }
  return params;
}

const MODE_ALL = 'ALL';

type Props = {
  filters: ChargeMatchingFilters;
  onFiltersChange: (filters: ChargeMatchingFilters) => void;
};

export const ChargeMatchingHeader = ({ filters, onFiltersChange }: Props): ReactElement => {
  const { selectableBusinesses, fetching: fetchingBusinesses } = useGetBusinesses();

  const update = (patch: Partial<ChargeMatchingFilters>): void => {
    onFiltersChange({ ...filters, ...patch });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-4">
        {/* Filters group */}
        <div className="flex flex-col gap-1">
          <Label htmlFor="charge-matching-mode">{t('Mode')}</Label>
          <Select
            value={filters.mode ?? MODE_ALL}
            onValueChange={value =>
              update({ mode: value === MODE_ALL ? null : (value as ChargeMatchQueueMode) })
            }
          >
            <SelectTrigger id="charge-matching-mode" className="w-44">
              <SelectValue placeholder={t('All')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={MODE_ALL}>{t('All')}</SelectItem>
              <SelectItem value={ChargeMatchQueueMode.DocBase}>{t('Doc Base')}</SelectItem>
              <SelectItem value={ChargeMatchQueueMode.TransactionBase}>
                {t('Transaction Base')}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="charge-matching-from-date">{t('From')}</Label>
          <Input
            id="charge-matching-from-date"
            type="date"
            className="w-40"
            max={filters.toDate ?? undefined}
            value={filters.fromDate ?? ''}
            onChange={event =>
              update({ fromDate: (event.target.value as TimelessDateString) || null })
            }
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="charge-matching-to-date">{t('To')}</Label>
          <Input
            id="charge-matching-to-date"
            type="date"
            className="w-40"
            min={filters.fromDate ?? undefined}
            value={filters.toDate ?? ''}
            onChange={event =>
              update({ toDate: (event.target.value as TimelessDateString) || null })
            }
          />
        </div>
        <div className="flex flex-col gap-1 min-w-52">
          <Label>{t('Business')}</Label>
          <ComboBox
            data={selectableBusinesses}
            disabled={fetchingBusinesses}
            placeholder={t('All businesses')}
            value={filters.businessId}
            onChange={businessId => update({ businessId })}
          />
        </div>

        {/* Sort toggle group (separate from the mode filter) */}
        <div className="flex flex-col gap-1 ms-auto">
          <Label>{t('Sort by')}</Label>
          <Tabs
            value={filters.sortBy}
            onValueChange={value => update({ sortBy: value as ChargeMatchQueueSortBy })}
          >
            <TabsList>
              <TabsTrigger value={ChargeMatchQueueSortBy.ByDate}>{t('Date')}</TabsTrigger>
              <TabsTrigger value={ChargeMatchQueueSortBy.ByScore}>{t('Match Score')}</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      {filters.sortBy === ChargeMatchQueueSortBy.ByScore && (
        <Alert>
          <Info className="size-4" />
          <AlertDescription>
            {t(
              'Note: Score-based sorting currently evaluates only the 100 most recent unmatched charges.',
            )}
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
};
