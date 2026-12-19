import { useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import { format } from 'date-fns';
import equal from 'deep-equal';
import { Filter } from 'lucide-react';
import { Controller, useForm, type SubmitHandler } from 'react-hook-form';
import { graphql } from 'react-relay';
import { encodeFilters } from '@/router/routes.js';
import { ChargeFilterType, type VatReportFilter } from '../../../gql/graphql.js';
import { type TimelessDateString } from '../../../helpers/index.js';
import { useUrlQuery } from '../../../hooks/use-url-query.js';
import { UserContext } from '../../../providers/user-provider.js';
import type { VatMonthlyReportFiltersQuery } from '../../../relay/__generated__/VatMonthlyReportFiltersQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { chargesTypeFilterOptions } from '../../charges/charges-filters/index.js';
import { PopUpModal } from '../../common/index.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { MonthPickerInput } from '../../common/inputs/month-picker-input.js';
import { Button } from '../../ui/button.js';
import { getDefaultVatReportMonth } from './utils.js';

/** The businesses the report can be issued for: the user's own. */
const adminBusinessesQuery = graphql`
  query VatMonthlyReportFiltersQuery {
    allAdminBusinesses {
      id
      name
    }
  }
`;

/**
 * The admin businesses as options, sorted by name, and the only one when there is a single one: an
 * input with one option is not a choice.
 */
function useAdminBusinessOptions(): {
  options: Array<{ value: string; label: string }>;
  soleAdminBusinessId: string | null;
  fetching: boolean;
} {
  // A failure is reported by the network layer.
  const [{ data, fetching }] = useSectionQuery<VatMonthlyReportFiltersQuery>(
    adminBusinessesQuery,
    {},
  );
  const options = useMemo(
    () =>
      (data?.allAdminBusinesses ?? [])
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(business => ({ value: business.id, label: business.name })),
    [data],
  );
  return {
    options,
    soleAdminBusinessId: options.length === 1 ? options[0].value : null,
    fetching: fetching && !data,
  };
}

interface VatMonthlyReportFilterFormProps {
  filter: VatReportFilter;
  setFilter: (filter?: VatReportFilter) => void;
  closeModal: () => void;
}

function VatMonthlyReportFilterForm({
  filter,
  setFilter,
  closeModal,
}: VatMonthlyReportFilterFormProps): ReactElement {
  const { control, handleSubmit, setValue } = useForm<VatReportFilter>({
    defaultValues: { ...filter },
  });
  const {
    options: adminBusinesses,
    fetching: feLoading,
    soleAdminBusinessId,
  } = useAdminBusinessOptions();

  // A single admin business is not a choice: pre-select it so the (disabled) input
  // and the submitted filter agree.
  useEffect(() => {
    if (soleAdminBusinessId) {
      setValue('financialEntityId', soleAdminBusinessId);
    }
  }, [soleAdminBusinessId, setValue]);

  const defaultPickerMonth = new Date(filter?.monthDate ?? getDefaultVatReportMonth());

  const onSubmit: SubmitHandler<VatReportFilter> = data => {
    setFilter(data);
    closeModal();
  };

  function clearFilter(): void {
    setFilter();
    closeModal();
  }

  function onSelectDate(date: Date | null): void {
    if (!date) {
      return;
    }
    const month = new Date(date.getFullYear(), date.getMonth(), 15);
    setValue('monthDate', format(month, 'yyyy-MM-dd') as TimelessDateString);
  }

  return (
    <>
      {feLoading ? <div>Loading...</div> : <div />}
      <form onSubmit={handleSubmit(onSubmit)}>
        <Controller
          name="financialEntityId"
          control={control}
          defaultValue={undefined}
          render={({ field, fieldState }): ReactElement => (
            <ComboBox
              {...field}
              data={adminBusinesses}
              value={soleAdminBusinessId ?? field.value}
              disabled={feLoading || !!soleAdminBusinessId}
              label="Report Issuer (Admin Business)"
              placeholder="Scroll to see all options"
              error={fieldState.error?.message}
            />
          )}
        />
        <Controller
          name="chargesType"
          control={control}
          defaultValue={filter.chargesType}
          render={({ field, fieldState }): ReactElement => (
            <ComboBox
              {...field}
              data={chargesTypeFilterOptions}
              value={field.value ?? ChargeFilterType.All}
              label="Charge Type"
              placeholder="Filter income/expense"
              error={fieldState.error?.message}
            />
          )}
        />
        <MonthPickerInput
          defaultValue={defaultPickerMonth}
          defaultDate={defaultPickerMonth}
          onChange={onSelectDate}
        />
        <div className="flex justify-center mt-5 gap-3">
          <button
            type="submit"
            className="text-white bg-indigo-500 border-0 py-2 px-8 focus:outline-hidden hover:bg-indigo-600 rounded-sm text-lg"
          >
            Filter
          </button>
          <button
            type="button"
            className="text-white bg-orange-500 border-0 py-2 px-8 focus:outline-hidden hover:bg-orange-600 rounded-sm text-lg"
            onClick={clearFilter}
          >
            Clear
          </button>
          <button
            type="button"
            className="text-white bg-rose-500 border-0 py-2 px-8 focus:outline-hidden hover:bg-rose-600 rounded-sm text-lg"
            onClick={closeModal}
          >
            Cancel
          </button>
        </div>
      </form>
    </>
  );
}

interface VatMonthlyReportFilterProps {
  filter: VatReportFilter;
  setFilter: (filter: VatReportFilter) => void;
}

export function VatMonthlyReportFilter({
  filter,
  setFilter,
}: VatMonthlyReportFilterProps): ReactElement {
  const [opened, setOpened] = useState(false);
  const { get, set } = useUrlQuery();

  const { userContext } = useContext(UserContext);

  function onSetFilter(newFilter?: VatReportFilter): void {
    newFilter ||= {
      financialEntityId: userContext?.context.adminBusinessId ?? filter.financialEntityId,
      monthDate: getDefaultVatReportMonth(),
    };
    // looks for actual changes before triggering update
    if (!equal(newFilter, filter)) {
      setFilter(newFilter);
    }
  }

  // update url on filter change
  useEffect(() => {
    const newFilter = encodeFilters(filter ?? {});
    const oldFilter = get('vatMonthlyReportFilters');
    if (newFilter !== oldFilter) {
      set('vatMonthlyReportFilters', newFilter);
    }
  }, [filter, get, set]);

  return (
    <>
      <PopUpModal opened={opened} onClose={(): void => setOpened(false)}>
        <VatMonthlyReportFilterForm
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
