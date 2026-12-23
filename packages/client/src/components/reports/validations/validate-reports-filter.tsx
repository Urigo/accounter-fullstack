import { useContext, useEffect, useState, type ReactElement } from 'react';
import { format, subYears } from 'date-fns';
import { dequal } from 'dequal';
import { Filter } from 'lucide-react';
import { Controller, useForm, type SubmitHandler } from 'react-hook-form';
import { encodeFilters } from '@/router/routes.js';
import type { ValidatePcn874ReportsQueryVariables } from '../../../gql/graphql.js';
import { type TimelessDateString } from '../../../helpers/index.js';
import { useGetAdminBusinesses } from '../../../hooks/use-get-admin-businesses.js';
import { useUrlQuery } from '../../../hooks/use-url-query.js';
import { t } from '../../../i18n/index.js';
import { UserContext } from '../../../providers/user-provider.js';
import { PopUpModal } from '../../common/index.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { MonthPickerInput } from '../../common/inputs/month-picker-input.js';
import { Button } from '../../ui/button.js';

interface ValidateReportsFilterFormProps {
  filter: ValidatePcn874ReportsQueryVariables;
  setFilter: (filter?: ValidatePcn874ReportsQueryVariables) => void;
  closeModal: () => void;
}

function ValidateReportsFilterForm({
  filter,
  setFilter,
  closeModal,
}: ValidateReportsFilterFormProps): ReactElement {
  const { control, handleSubmit, setValue } = useForm<ValidatePcn874ReportsQueryVariables>({
    defaultValues: { ...filter },
  });
  const {
    selectableAdminBusinesses: adminBusinesses,
    fetching: feLoading,
    soleAdminBusinessId,
  } = useGetAdminBusinesses();

  // A single admin business is not a choice: pre-select it so the (disabled) input
  // and the submitted filter agree.
  useEffect(() => {
    if (soleAdminBusinessId) {
      setValue('businessId', soleAdminBusinessId);
    }
  }, [soleAdminBusinessId, setValue]);

  const onSubmit: SubmitHandler<ValidatePcn874ReportsQueryVariables> = data => {
    setFilter(data);
    closeModal();
  };

  return (
    <>
      {feLoading ? <div>{t('Loading…')}</div> : <div />}
      <form onSubmit={handleSubmit(onSubmit)}>
        <Controller
          name="businessId"
          control={control}
          defaultValue={undefined}
          render={({ field, fieldState }): ReactElement => (
            <ComboBox
              {...field}
              data={adminBusinesses}
              value={soleAdminBusinessId ?? field.value}
              disabled={feLoading || !!soleAdminBusinessId}
              label={t('Report Issuer')}
              placeholder={t('Scroll to see all options')}
              error={fieldState.error?.message}
            />
          )}
        />
        <MonthPickerInput
          label={t('From date')}
          defaultValue={filter?.fromMonthDate ? new Date(filter.fromMonthDate) : new Date()}
          defaultDate={filter?.fromMonthDate ? new Date(filter.fromMonthDate) : new Date()}
          onChange={date => {
            if (!date) {
              return;
            }
            const month = new Date(date.getFullYear(), date.getMonth(), 15);
            setValue('fromMonthDate', format(month, 'yyyy-MM-dd') as TimelessDateString);
          }}
        />
        <MonthPickerInput
          label={t('To date')}
          defaultValue={filter?.toMonthDate ? new Date(filter.toMonthDate) : new Date()}
          defaultDate={filter?.toMonthDate ? new Date(filter.toMonthDate) : new Date()}
          onChange={date => {
            if (!date) {
              return;
            }
            const month = new Date(date.getFullYear(), date.getMonth(), 15);
            setValue('toMonthDate', format(month, 'yyyy-MM-dd') as TimelessDateString);
          }}
        />
        <div className="flex justify-center mt-5 gap-3">
          <Button type="submit">{t('Filter')}</Button>
          <Button type="button" onClick={closeModal}>
            {t('Cancel')}
          </Button>
        </div>
      </form>
    </>
  );
}

interface ValidateReportsFilterProps {
  filter: ValidatePcn874ReportsQueryVariables;
  setFilter: (filter: ValidatePcn874ReportsQueryVariables) => void;
}

export function ValidateReportsFilter({
  filter,
  setFilter,
}: ValidateReportsFilterProps): ReactElement {
  const [opened, setOpened] = useState(false);
  const { get, set } = useUrlQuery();

  const { userContext } = useContext(UserContext);

  function onSetFilter(newFilter?: ValidatePcn874ReportsQueryVariables): void {
    newFilter ||= {
      businessId: userContext?.context.adminBusinessId ?? filter.businessId,
      fromMonthDate: format(subYears(new Date(), 1), 'yyyy-MM-15') as TimelessDateString,
      toMonthDate: format(new Date(), 'yyyy-MM-15') as TimelessDateString,
    };
    // looks for actual changes before triggering update
    if (!dequal(newFilter, filter)) {
      setFilter(newFilter);
    }
  }

  // update url on filter change
  useEffect(() => {
    const newFilter = encodeFilters(filter ?? {});
    const oldFilter = get('validateReportsFilters');
    if (newFilter !== oldFilter) {
      set('validateReportsFilters', newFilter);
    }
  }, [filter, get, set]);

  return (
    <>
      <PopUpModal opened={opened} onClose={(): void => setOpened(false)}>
        <ValidateReportsFilterForm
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
