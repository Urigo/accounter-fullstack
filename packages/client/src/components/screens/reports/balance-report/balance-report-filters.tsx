import { useCallback, useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import { dequal } from 'dequal';
import { Filter } from 'lucide-react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useGetAdminBusinesses } from '@/hooks/use-get-admin-businesses.js';
import { useGetFinancialAccounts } from '@/hooks/use-get-financial-accounts.js';
import { encodeFilters } from '@/router/routes.js';
import type { BalanceReportScreenQueryVariables } from '../../../../gql/graphql.js';
import { TIMELESS_DATE_REGEX, type TimelessDateString } from '../../../../helpers/index.js';
import { useGetFinancialEntities } from '../../../../hooks/use-get-financial-entities.js';
import { useGetTags } from '../../../../hooks/use-get-tags.js';
import { useUrlQuery } from '../../../../hooks/use-url-query.js';
import { t } from '../../../../i18n/index.js';
import { UserContext } from '../../../../providers/user-provider.js';
import {
  ComboBox,
  DatePickerInput,
  MultiSelect,
  PopUpModal,
  SimpleGrid,
} from '../../../common/index.js';
import { Button } from '../../../ui/button.js';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '../../../ui/form.js';
import { Indicator } from '../../../ui/indicator.js';
import { Switch } from '../../../ui/switch.js';

export function encodeBalanceReportFilters(filter?: BalanceReportFilter | null): string | null {
  return encodeFilters(filter ?? null);
}

export const BALANCE_REPORT_FILTERS_QUERY_PARAM = 'balanceReportFilters';

export const Periods = {
  MONTHLY: 'Monthly',
  BI_MONTHLY: 'Bi-monthly',
  QUARTERLY: 'Quarterly',
  SEMI_ANNUALLY: 'Semi-Annually',
  ANNUALLY: 'Annually',
} as const;

export type Period = (typeof Periods)[keyof typeof Periods];

const PERIOD_LABELS: Record<Period, string> = {
  [Periods.MONTHLY]: t('Monthly'),
  [Periods.BI_MONTHLY]: t('Bi-monthly'),
  [Periods.QUARTERLY]: t('Quarterly'),
  [Periods.SEMI_ANNUALLY]: t('Semi-Annually'),
  [Periods.ANNUALLY]: t('Annually'),
};

const balanceReportFilterSchema = z.object({
  ownerId: z.string().optional(),
  fromDate: z.string().regex(TIMELESS_DATE_REGEX, t('Date must be in format yyyy-mm-dd')),
  toDate: z.string().regex(TIMELESS_DATE_REGEX, t('Date must be in format yyyy-mm-dd')),
  period: z.enum([
    Periods.MONTHLY,
    Periods.BI_MONTHLY,
    Periods.QUARTERLY,
    Periods.SEMI_ANNUALLY,
    Periods.ANNUALLY,
  ]),
  filterFinancialAccounts: z.boolean(),
  financialAccountsBusinesses: z.array(z.string()),
  includedCounterparties: z.array(z.string()),
  excludedCounterparties: z.array(z.string()),
  includedTags: z.array(z.string()),
  excludedTags: z.array(z.string()),
  includedAccounts: z.array(z.string()),
  excludedAccounts: z.array(z.string()),
});

type BalanceReportFilterFormValues = z.infer<typeof balanceReportFilterSchema>;

export type BalanceReportFilter = BalanceReportScreenQueryVariables & {
  period: Period;
  filterFinancialAccounts: boolean;
  financialAccountsBusinesses?: string[];
  includedCounterparties: string[];
  excludedCounterparties: string[];
  includedTags: string[];
  excludedTags: string[];
  includedAccounts: string[];
  excludedAccounts: string[];
};

function filterToFormValues(
  filter: BalanceReportFilter,
  defaultFinancialAccountsBusinesses: string[],
): BalanceReportFilterFormValues {
  return {
    ownerId: filter.ownerId ?? undefined,
    fromDate: filter.fromDate,
    toDate: filter.toDate,
    period: filter.period ?? Periods.MONTHLY,
    filterFinancialAccounts: filter.filterFinancialAccounts ?? true,
    financialAccountsBusinesses:
      filter.financialAccountsBusinesses ?? defaultFinancialAccountsBusinesses,
    includedCounterparties: filter.includedCounterparties ?? [],
    excludedCounterparties: filter.excludedCounterparties ?? [],
    includedTags: filter.includedTags ?? [],
    excludedTags: filter.excludedTags ?? [],
    includedAccounts: filter.includedAccounts ?? [],
    excludedAccounts: filter.excludedAccounts ?? [],
  };
}

interface BalanceReportFiltersFormProps {
  filter: BalanceReportFilter;
  setFilter: (filter: BalanceReportFilter) => void;
  closeModal: () => void;
}

function BalanceReportFiltersForm({
  filter,
  setFilter,
  closeModal,
}: BalanceReportFiltersFormProps): ReactElement {
  const { userContext } = useContext(UserContext);
  const defaultFinancialAccountsBusinesses = useMemo(
    () => userContext?.context.financialAccountsBusinessesIds ?? [],
    [userContext?.context.financialAccountsBusinessesIds],
  );
  const form = useForm<BalanceReportFilterFormValues>({
    resolver: zodResolver(balanceReportFilterSchema),
    defaultValues: filterToFormValues(filter, defaultFinancialAccountsBusinesses),
  });

  const {
    selectableAdminBusinesses: adminBusinesses,
    fetching: fetchingAdminBusinesses,
    soleAdminBusinessId,
  } = useGetAdminBusinesses();
  const { selectableFinancialEntities: financialEntities, fetching: financialEntitiesFetching } =
    useGetFinancialEntities();
  const { selectableFinancialAccounts: financialAccounts, fetching: financialAccountsFetching } =
    useGetFinancialAccounts();
  const { selectableTags: allTags, fetching: tagsFetching } = useGetTags();

  // A single admin business is not a choice: pre-select it so the (disabled) input
  // and the submitted filter agree.
  useEffect(() => {
    if (soleAdminBusinessId) {
      form.setValue('ownerId', soleAdminBusinessId);
    }
  }, [soleAdminBusinessId, form]);

  const onSubmit: SubmitHandler<BalanceReportFilterFormValues> = data => {
    setFilter(data as BalanceReportFilter);
    closeModal();
  };

  const includedCounterparties = form.watch('includedCounterparties');
  const shouldBlockExcludedCounterparties = useMemo(
    () => includedCounterparties.length > 0,
    [includedCounterparties],
  );
  const includedTags = form.watch('includedTags');
  const shouldBlockExcludedTags = useMemo(() => includedTags.length > 0, [includedTags]);
  const includedAccounts = form.watch('includedAccounts');
  const shouldBlockExcludedAccounts = useMemo(
    () => includedAccounts.length > 0,
    [includedAccounts],
  );
  const filterFinancialAccounts = form.watch('filterFinancialAccounts');
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)}>
        <SimpleGrid cols={2}>
          <FormField
            control={form.control}
            name="ownerId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Admin Business')}</FormLabel>
                <FormControl>
                  <ComboBox
                    onChange={field.onChange}
                    data={adminBusinesses}
                    value={soleAdminBusinessId ?? field.value}
                    disabled={fetchingAdminBusinesses || !!soleAdminBusinessId}
                    placeholder={t('Scroll to see all options')}
                    formPart
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="fromDate"
            render={({ field, fieldState }) => (
              <FormItem>
                <FormLabel htmlFor="balance-report-from-date">{t('From Date')}</FormLabel>
                <FormControl>
                  <DatePickerInput
                    id="balance-report-from-date"
                    onChange={date => {
                      if (date !== field.value) field.onChange(date);
                    }}
                    value={(field.value as TimelessDateString) ?? undefined}
                    aria-invalid={!!fieldState.error}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="toDate"
            render={({ field, fieldState }) => (
              <FormItem>
                <FormLabel htmlFor="balance-report-to-date">{t('To Date')}</FormLabel>
                <FormControl>
                  <DatePickerInput
                    id="balance-report-to-date"
                    onChange={date => {
                      if (date !== field.value) field.onChange(date);
                    }}
                    value={(field.value as TimelessDateString) ?? undefined}
                    aria-invalid={!!fieldState.error}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="period"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Period')}</FormLabel>
                <FormControl>
                  <ComboBox
                    onChange={field.onChange}
                    data={Object.values(Periods).map(period => ({
                      value: period,
                      label: PERIOD_LABELS[period],
                    }))}
                    value={field.value}
                    placeholder={t('Select period')}
                    formPart
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="filterFinancialAccounts"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Filter Out Financial Accounts')}</FormLabel>
                <FormControl>
                  <div className="flex h-9 items-center">
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                  </div>
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="financialAccountsBusinesses"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Financial Accounts Businesses')}</FormLabel>
                <FormControl>
                  <MultiSelect
                    asChild
                    options={financialEntities}
                    onValueChange={field.onChange}
                    defaultValue={field.value ?? []}
                    value={field.value ?? []}
                    placeholder={t('Scroll to see all options')}
                    variant="default"
                    disabled={financialEntitiesFetching || !filterFinancialAccounts}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="includedCounterparties"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Included Counterparties')}</FormLabel>
                <FormControl>
                  <MultiSelect
                    asChild
                    options={financialEntities}
                    onValueChange={field.onChange}
                    defaultValue={field.value ?? []}
                    value={field.value ?? []}
                    placeholder={t('Scroll to see all options')}
                    variant="default"
                    disabled={financialEntitiesFetching}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="excludedCounterparties"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Excluded Counterparties')}</FormLabel>
                <FormControl>
                  <MultiSelect
                    asChild
                    options={financialEntities}
                    onValueChange={field.onChange}
                    defaultValue={field.value ?? []}
                    value={field.value ?? []}
                    placeholder={t('Scroll to see all options')}
                    variant="default"
                    disabled={financialEntitiesFetching || shouldBlockExcludedCounterparties}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="includedAccounts"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Included Accounts')}</FormLabel>
                <FormControl>
                  <MultiSelect
                    asChild
                    options={financialAccounts}
                    onValueChange={field.onChange}
                    defaultValue={field.value ?? []}
                    value={field.value ?? []}
                    placeholder={t('Scroll to see all options')}
                    variant="default"
                    disabled={financialAccountsFetching}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="excludedAccounts"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Excluded Accounts')}</FormLabel>
                <FormControl>
                  <MultiSelect
                    asChild
                    options={financialAccounts}
                    onValueChange={field.onChange}
                    defaultValue={field.value ?? []}
                    value={field.value ?? []}
                    placeholder={t('Scroll to see all options')}
                    variant="default"
                    disabled={financialAccountsFetching || shouldBlockExcludedAccounts}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="includedTags"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Included Tags')}</FormLabel>
                <FormControl>
                  <MultiSelect
                    asChild
                    options={allTags}
                    onValueChange={field.onChange}
                    defaultValue={field.value ?? []}
                    value={field.value ?? []}
                    placeholder={t('Scroll to see all options')}
                    variant="default"
                    disabled={tagsFetching}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="excludedTags"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Excluded Tags')}</FormLabel>
                <FormControl>
                  <MultiSelect
                    asChild
                    options={allTags}
                    onValueChange={field.onChange}
                    defaultValue={field.value ?? []}
                    value={field.value ?? []}
                    placeholder={t('Scroll to see all options')}
                    variant="default"
                    disabled={tagsFetching || shouldBlockExcludedTags}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </SimpleGrid>
        <div className="flex justify-center mt-5 gap-3">
          <Button type="submit" disabled={fetchingAdminBusinesses}>
            {t('Filter')}
          </Button>
          <Button type="button" variant="destructive" onClick={closeModal}>
            {t('Cancel')}
          </Button>
        </div>
      </form>
    </Form>
  );
}

interface BalanceReportFiltersProps {
  filter: BalanceReportFilter;
  setFilter: (filter: BalanceReportFilter) => void;
  initiallyOpened?: boolean;
}

export function BalanceReportFilters({
  filter,
  setFilter,
  initiallyOpened = false,
}: BalanceReportFiltersProps): ReactElement {
  const [opened, setOpened] = useState(initiallyOpened);
  const [isFiltered, setIsFiltered] = useState(!!filter);
  const { get, set } = useUrlQuery();

  // update url on filter change
  useEffect(() => {
    const newFilter = encodeBalanceReportFilters(filter);
    const oldFilter = get(BALANCE_REPORT_FILTERS_QUERY_PARAM);
    if (newFilter !== oldFilter) {
      set(BALANCE_REPORT_FILTERS_QUERY_PARAM, newFilter);
    }
  }, [filter, get, set]);

  const onSetFilter = useCallback(
    (newFilter: BalanceReportFilter) => {
      // looks for actual changes before triggering update
      if (!dequal(newFilter, filter)) {
        setFilter(newFilter);
        setIsFiltered(!!newFilter);
      }
    },
    [filter, setFilter],
  );

  return (
    <div className="flex flex-row gap-5 items-center">
      <PopUpModal opened={opened} onClose={(): void => setOpened(false)} modalSize="xl">
        <BalanceReportFiltersForm
          filter={filter}
          setFilter={onSetFilter}
          closeModal={(): void => setOpened(false)}
        />
      </PopUpModal>
      <Indicator inline size={16} disabled={!isFiltered}>
        <Button
          variant="outline"
          size="icon"
          className="size-7.5"
          onClick={(): void => setOpened(true)}
        >
          <Filter className="size-5" />
        </Button>
      </Indicator>
    </div>
  );
}
