import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { dequal } from 'dequal';
import { Filter } from 'lucide-react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { encodeFilters } from '@/router/routes.js';
import type { DepreciationReportFilter } from '../../../../gql/schema-types.js';
import { useGetAdminBusinesses } from '../../../../hooks/use-get-admin-businesses.js';
import { useReportYearBounds } from '../../../../hooks/use-report-year-bounds.js';
import { useUrlQuery } from '../../../../hooks/use-url-query.js';
import { ComboBox, NumberInput } from '../../../common/index.js';
import { Button } from '../../../ui/button.js';
import { Dialog, DialogContent, DialogFooter, DialogTrigger } from '../../../ui/dialog.js';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '../../../ui/form.js';
import { DEPRECIATION_REPORT_FILTERS_QUERY_PARAM } from './depreciation-report-filters-utils.js';
import { useReportLabels, type ReportLang, type TranslateFn } from './i18n.js';

/**
 * How many years past the current one the report may be asked for: a future year projects the
 * depreciation of the assets held today, and the longest-lived of them (buildings) depreciate over
 * decades.
 */
export const DEPRECIATION_FUTURE_YEARS = 50;

interface DepreciationReportFiltersFormProps {
  filter: DepreciationReportFilter;
  setFilter: (filter: DepreciationReportFilter) => void;
  close: () => void;
  t: TranslateFn;
}

function DepreciationReportFiltersForm({
  filter,
  setFilter,
  close,
  t,
}: DepreciationReportFiltersFormProps): ReactElement {
  const form = useForm<DepreciationReportFilter>({
    defaultValues: { ...filter },
  });
  const { control, handleSubmit } = form;
  // From the business's first year, and into the future; the year already selected (e.g. from the
  // URL) stays valid even outside that range
  const { minYear, maxYear } = useReportYearBounds({
    maxYear: new Date().getFullYear() + DEPRECIATION_FUTURE_YEARS,
    keepYears: [filter.year],
  });
  const {
    selectableAdminBusinesses: owners,
    fetching: ownersFetching,
    soleAdminBusinessId,
  } = useGetAdminBusinesses();

  // A single owner is not a choice: pre-select it so the (disabled) input and the
  // submitted filter agree.
  useEffect(() => {
    if (soleAdminBusinessId) {
      form.setValue('financialEntityId', soleAdminBusinessId);
    }
  }, [soleAdminBusinessId, form]);

  const onSubmit: SubmitHandler<DepreciationReportFilter> = data => {
    setFilter({ ...data, year: Number(data.year) });
    close();
  };

  return (
    <Form {...form}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <FormField
          name="year"
          control={control}
          rules={{
            required: t('filterYearRequired'),
            validate: (value): boolean | string => {
              const year = Number(value);
              const yearValid = Number.isInteger(year) && year >= minYear && year <= maxYear;
              return yearValid || t('filterYearInvalid', { min: minYear, max: maxYear });
            },
          }}
          render={({ field }): ReactElement => (
            <FormItem>
              <FormLabel>{t('filterYear')}</FormLabel>
              <FormControl>
                <NumberInput {...field} hideControls decimalScale={0} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          name="financialEntityId"
          defaultValue={filter?.financialEntityId}
          control={control}
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('filterOwner')}</FormLabel>
              <ComboBox
                {...field}
                data={owners}
                value={soleAdminBusinessId ?? field.value ?? undefined}
                disabled={ownersFetching || !!soleAdminBusinessId}
                placeholder={t('filterOwnerPlaceholder')}
                formPart
              />
              <FormMessage />
            </FormItem>
          )}
        />
        <DialogFooter>
          <Button type="submit" disabled={ownersFetching}>
            {t('filterSubmit')}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}

interface DepreciationReportFiltersProps {
  filter: DepreciationReportFilter;
  setFilter: (filter: DepreciationReportFilter) => void;
  lang: ReportLang;
}

export function DepreciationReportFilters({
  filter,
  setFilter,
  lang,
}: DepreciationReportFiltersProps): ReactElement {
  const t = useReportLabels(lang);
  const [isOpen, setIsOpen] = useState(false);
  const { get, set } = useUrlQuery();

  // update url on filter change
  useEffect(() => {
    const newFilter = encodeFilters(filter);
    const oldFilter = get(DEPRECIATION_REPORT_FILTERS_QUERY_PARAM);
    if (newFilter !== oldFilter) {
      set(DEPRECIATION_REPORT_FILTERS_QUERY_PARAM, newFilter);
    }
  }, [filter, get, set]);

  const onSetFilter = useCallback(
    (newFilter: DepreciationReportFilter) => {
      // looks for actual changes before triggering update
      if (!dequal(newFilter, filter)) {
        setFilter(newFilter);
      }
    },
    [filter, setFilter],
  );

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="icon">
          <Filter size={20} />
        </Button>
      </DialogTrigger>
      <DialogContent
        className="sm:max-w-[425px]"
        dir={lang === 'he' ? 'rtl' : undefined}
        lang={lang === 'he' ? 'he' : undefined}
      >
        <DepreciationReportFiltersForm
          filter={filter}
          setFilter={onSetFilter}
          close={() => setIsOpen(false)}
          t={t}
        />
      </DialogContent>
    </Dialog>
  );
}
