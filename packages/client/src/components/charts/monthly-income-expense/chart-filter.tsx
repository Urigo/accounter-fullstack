import { useEffect, useState, type ReactElement } from 'react';
import { format } from 'date-fns';
import equal from 'deep-equal';
import { Filter } from 'lucide-react';
import { Controller, useForm, type SubmitHandler } from 'react-hook-form';
import { encodeFilters } from '@/router/routes.js';
import { Currency, type IncomeExpenseChartFilters } from '../../../gql/graphql.js';
import { TIMELESS_DATE_REGEX, type TimelessDateString } from '../../../helpers/index.js';
import { useUrlQuery } from '../../../hooks/use-url-query.js';
import { t } from '../../../i18n/index.js';
import { PopUpModal } from '../../common/index.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { MonthPickerInput } from '../../common/inputs/month-picker-input.js';
import { Button } from '../../ui/button.js';

interface ChartFilterFormProps {
  filter: IncomeExpenseChartFilters;
  setFilter: (filter?: IncomeExpenseChartFilters) => void;
  closeModal: () => void;
}

function ChartFilterForm({ filter, setFilter, closeModal }: ChartFilterFormProps): ReactElement {
  const { handleSubmit, control, trigger } = useForm<IncomeExpenseChartFilters>({
    defaultValues: { ...filter },
  });

  const onSubmit: SubmitHandler<IncomeExpenseChartFilters> = data => {
    setFilter(data);
    closeModal();
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <Controller
        name="fromDate"
        control={control}
        rules={{
          pattern: {
            value: TIMELESS_DATE_REGEX,
            message: t('Date must be in format yyyy-mm-dd'),
          },
        }}
        render={({ field, fieldState }): ReactElement => (
          <MonthPickerInput
            {...field}
            label={t('From Date')}
            value={field.value ? new Date(field.value) : null}
            onChange={date => {
              trigger('fromDate');
              field.onChange(date ? format(date, 'yyyy-MM-dd') : undefined);
            }}
            error={fieldState.error?.message}
          />
        )}
      />
      <Controller
        name="toDate"
        control={control}
        rules={{
          pattern: {
            value: TIMELESS_DATE_REGEX,
            message: t('Date must be in format yyyy-mm-dd'),
          },
        }}
        render={({ field, fieldState }): ReactElement => (
          <MonthPickerInput
            {...field}
            label={t('To Date')}
            value={field.value ? new Date(field.value) : null}
            onChange={date => {
              trigger('toDate');
              field.onChange(date ? format(date, 'yyyy-MM-dd') : undefined);
            }}
            error={fieldState.error?.message}
          />
        )}
      />
      <Controller
        name="currency"
        control={control}
        // Mantine's Select took `defaultValue` directly; ComboBox is controlled, so the
        // default belongs to the field.
        defaultValue={Currency.Usd}
        render={({ field, fieldState }): ReactElement => (
          <ComboBox
            {...field}
            label={t('Currency')}
            error={fieldState.error?.message}
            data={Object.values(Currency).map(currency => ({
              value: currency,
              label: currency,
            }))}
          />
        )}
      />
      <div className="flex justify-center mt-5 gap-3">
        <button
          type="submit"
          className="text-white bg-indigo-500 border-0 py-2 px-8 focus:outline-hidden hover:bg-indigo-600 rounded-sm text-lg"
        >
          {t('Filter')}
        </button>
        <button
          type="button"
          className="text-white bg-rose-500 border-0 py-2 px-8 focus:outline-hidden hover:bg-rose-600 rounded-sm text-lg"
          onClick={closeModal}
        >
          {t('Cancel')}
        </button>
      </div>
    </form>
  );
}

interface ChargeFilterProps {
  filter: IncomeExpenseChartFilters;
  setFilter: (filter: IncomeExpenseChartFilters) => void;
}

export function ChartFilter({ filter, setFilter }: ChargeFilterProps): ReactElement {
  const [opened, setOpened] = useState(false);
  const { get, set } = useUrlQuery();

  function onSetFilter(newFilter?: IncomeExpenseChartFilters): void {
    newFilter ||= {
      fromDate: format(new Date(), 'yyyy-MM-DD') as TimelessDateString,
      toDate: format(new Date(), 'yyyy-MM-DD') as TimelessDateString,
    };
    // looks for actual changes before triggering update
    if (!equal(newFilter, filter)) {
      setFilter(newFilter);
    }
  }

  // update url on filter change
  useEffect(() => {
    const newFilter = encodeFilters(filter);
    const oldFilter = get('MonthlyIncomeExpenseChartFilters');
    if (newFilter !== oldFilter) {
      set('MonthlyIncomeExpenseChartFilters', newFilter);
    }
  }, [filter, get, set]);

  return (
    <>
      <PopUpModal opened={opened} onClose={(): void => setOpened(false)}>
        <ChartFilterForm
          filter={filter}
          setFilter={onSetFilter}
          closeModal={(): void => setOpened(false)}
        />
      </PopUpModal>
      <Button
        variant="outline"
        size="icon"
        className="size-7.5"
        onClick={(): void => setOpened(true)}
      >
        <Filter className="size-5" />
      </Button>
    </>
  );
}
