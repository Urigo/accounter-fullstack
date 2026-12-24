import { useContext, useState, type ReactElement } from 'react';
import { format, startOfMonth, startOfYear, subMonths, subYears } from 'date-fns';
import { Filter } from 'lucide-react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { TIMELESS_DATE_REGEX, type TimelessDateString } from '../../../../helpers/index.js';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import { Switch } from '../../../ui/switch.js';
import { useFilterOptions } from './filter-options.js';
import {
  defaultBalanceReportFilter,
  filterConditions,
  PERIOD_LENGTHS,
  sameIds,
  type BalanceReportFilter,
  type BalanceReportPeriodLength,
} from './utils.js';

const PERIOD_LABELS: Record<BalanceReportPeriodLength, string> = {
  MONTHLY: t('Monthly'),
  BI_MONTHLY: t('Bi-monthly'),
  QUARTERLY: t('Quarterly'),
  SEMI_ANNUALLY: t('Semi-Annually'),
  ANNUALLY: t('Annually'),
};

const dateField = z.string().regex(TIMELESS_DATE_REGEX, t('Date must be in format yyyy-mm-dd'));

const balanceReportFilterSchema = z
  .object({
    businessId: z.string().optional(),
    fromDate: dateField,
    toDate: dateField,
    period: z.enum(PERIOD_LENGTHS),
    excludeInternalTransfers: z.boolean(),
    internalBusinessIds: z.array(z.string()),
    includedCounterparties: z.array(z.string()),
    excludedCounterparties: z.array(z.string()),
    includedTags: z.array(z.string()),
    excludedTags: z.array(z.string()),
    includedAccounts: z.array(z.string()),
    excludedAccounts: z.array(z.string()),
  })
  .refine(({ fromDate, toDate }) => fromDate <= toDate, {
    path: ['toDate'],
    message: t('From date must be before or equal to to date.'),
  });

type FormValues = z.infer<typeof balanceReportFilterSchema>;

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
  const adminBusinessId = userContext?.context.adminBusinessId;
  const ownAccounts = userContext?.context.financialAccountsBusinessesIds ?? [];
  const form = useForm<FormValues>({
    resolver: zodResolver(balanceReportFilterSchema),
    defaultValues: {
      ...filter,
      businessId: filter.businessId ?? adminBusinessId,
      excludeInternalTransfers: !filter.includeInternalTransfers,
      internalBusinessIds: filter.internalBusinessIds ?? ownAccounts,
    },
  });

  const {
    loading: optionsFetching,
    adminBusinesses,
    financialEntities,
    financialAccounts,
    tags: allTags,
  } = useFilterOptions();

  const onSubmit: SubmitHandler<FormValues> = ({
    businessId,
    excludeInternalTransfers,
    internalBusinessIds,
    ...values
  }) => {
    setFilter({
      ...values,
      compareYearBefore: filter.compareYearBefore,
      dailyBankBalance: filter.dailyBankBalance,
      fromDate: values.fromDate as TimelessDateString,
      toDate: values.toDate as TimelessDateString,
      businessId: businessId === adminBusinessId ? undefined : businessId,
      includeInternalTransfers: !excludeInternalTransfers,
      // The default list stays out of the address, so the report follows the settings.
      internalBusinessIds: sameIds(internalBusinessIds, ownAccounts)
        ? undefined
        : internalBusinessIds,
    });
    closeModal();
  };
  const clearFilter = (): void => {
    setFilter({
      ...defaultBalanceReportFilter(),
      compareYearBefore: filter.compareYearBefore,
      dailyBankBalance: filter.dailyBankBalance,
    });
    closeModal();
  };

  const shouldBlockExcludedCounterparties = form.watch('includedCounterparties').length > 0;
  const shouldBlockExcludedTags = form.watch('includedTags').length > 0;
  const shouldBlockExcludedAccounts = form.watch('includedAccounts').length > 0;
  const excludeInternalTransfers = form.watch('excludeInternalTransfers');
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)}>
        <SimpleGrid cols={2}>
          <FormField
            control={form.control}
            name="businessId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Admin Business')}</FormLabel>
                <FormControl>
                  <ComboBox
                    onChange={field.onChange}
                    data={adminBusinesses}
                    value={field.value}
                    disabled={optionsFetching || adminBusinesses.length === 1}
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
                    data={PERIOD_LENGTHS.map(length => ({
                      value: length,
                      label: PERIOD_LABELS[length],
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
            name="excludeInternalTransfers"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Leave out transfers between own accounts')}</FormLabel>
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
            name="internalBusinessIds"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Own accounts')}</FormLabel>
                <FormControl>
                  <MultiSelect
                    asChild
                    options={financialEntities}
                    onValueChange={field.onChange}
                    defaultValue={field.value ?? []}
                    value={field.value ?? []}
                    placeholder={t('Scroll to see all options')}
                    variant="default"
                    disabled={optionsFetching || !excludeInternalTransfers}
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
                    disabled={optionsFetching}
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
                    disabled={optionsFetching || shouldBlockExcludedCounterparties}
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
                    disabled={optionsFetching}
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
                    disabled={optionsFetching || shouldBlockExcludedAccounts}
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
                    disabled={optionsFetching}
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
                    disabled={optionsFetching || shouldBlockExcludedTags}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </SimpleGrid>
        <div className="flex justify-center mt-5 gap-3">
          <Button type="submit">{t('Filter')}</Button>
          <Button type="button" variant="outline" onClick={clearFilter}>
            {t('Clear')}
          </Button>
          <Button type="button" variant="ghost" onClick={closeModal}>
            {t('Cancel')}
          </Button>
        </div>
      </form>
    </Form>
  );
}

type Range = Pick<BalanceReportFilter, 'fromDate' | 'toDate'>;

const day = (date: Date): TimelessDateString => format(date, 'yyyy-MM-dd') as TimelessDateString;

/** The ranges one click away. */
function rangePresets(today = new Date()): Array<{ label: string; range: Range }> {
  const thisYear = startOfYear(today);
  const lastYear = subYears(thisYear, 1);
  return [
    { label: t('Last 12 months'), range: defaultBalanceReportFilter(today) },
    { label: t('This year'), range: { fromDate: day(thisYear), toDate: day(today) } },
    {
      label: String(lastYear.getFullYear()),
      range: {
        fromDate: day(lastYear),
        toDate: `${lastYear.getFullYear()}-12-31` as TimelessDateString,
      },
    },
    {
      label: t('Last 3 years'),
      range: { fromDate: day(startOfMonth(subMonths(today, 35))), toDate: day(today) },
    },
  ];
}

interface BalanceReportFiltersProps {
  filter: BalanceReportFilter;
  setFilter: (filter: BalanceReportFilter) => void;
  /** Starts another report, for the pointer reaching the button that asks for it. */
  prefetchReport: (filter: BalanceReportFilter) => void;
}

/** The range and the period, one click each, and the rest of the filters behind a button. */
export function BalanceReportFilters({
  filter,
  setFilter,
  prefetchReport,
}: BalanceReportFiltersProps): ReactElement {
  const [opened, setOpened] = useState(false);

  return (
    <div className="flex flex-row flex-wrap items-center gap-2">
      <PopUpModal opened={opened} onClose={(): void => setOpened(false)} modalSize="xl">
        <BalanceReportFiltersForm
          filter={filter}
          setFilter={setFilter}
          closeModal={(): void => setOpened(false)}
        />
      </PopUpModal>
      <div role="group" aria-label={t('Dates')} className="flex flex-wrap items-center gap-1">
        {rangePresets().map(({ label, range: { fromDate, toDate } }) => {
          const next = { ...filter, fromDate, toDate };
          const isCurrent = filter.fromDate === fromDate && filter.toDate === toDate;
          return (
            <Button
              key={label}
              variant={isCurrent ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={isCurrent}
              onClick={() => setFilter(next)}
              onPointerEnter={() => prefetchReport(next)}
              onFocus={() => prefetchReport(next)}
            >
              {label}
            </Button>
          );
        })}
      </div>
      <Select
        value={filter.period}
        onValueChange={period =>
          setFilter({ ...filter, period: period as BalanceReportPeriodLength })
        }
      >
        <SelectTrigger size="sm" aria-label={t('Period')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PERIOD_LENGTHS.map(length => (
            <SelectItem key={length} value={length}>
              {PERIOD_LABELS[length]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        variant={filter.compareYearBefore ? 'default' : 'outline'}
        size="sm"
        aria-pressed={filter.compareYearBefore}
        onClick={() => setFilter({ ...filter, compareYearBefore: !filter.compareYearBefore })}
      >
        {t('Compare with the year before')}
      </Button>
      <Indicator inline size={16} disabled={filterConditions(filter).length === 0}>
        <Button
          variant="outline"
          size="icon"
          className="size-7.5"
          aria-label={t('More filters')}
          onClick={(): void => setOpened(true)}
        >
          <Filter className="size-5" />
        </Button>
      </Indicator>
    </div>
  );
}
