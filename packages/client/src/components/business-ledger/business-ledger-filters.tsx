import { useContext, useEffect, useState, type ReactElement } from 'react';
import equal from 'deep-equal';
import { Filter } from 'lucide-react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { encodeFilters } from '@/router/routes.js';
import { type BusinessTransactionsFilter } from '../../gql/graphql.js';
import { isObjectEmpty, TIMELESS_DATE_REGEX } from '../../helpers/index.js';
import { useGetAdminBusinesses } from '../../hooks/use-get-admin-businesses.js';
import { useGetBusinesses } from '../../hooks/use-get-businesses.js';
import { useUrlQuery } from '../../hooks/use-url-query.js';
import { t } from '../../i18n/index.js';
import { UserContext } from '../../providers/user-provider.js';
import { PopUpModal } from '../common/index.js';
import { ComboBox } from '../common/inputs/combo-box.js';
import { DatePickerInput } from '../common/inputs/date-picker-input.js';
import { NegatableMultiSelect } from '../common/inputs/negatable-multi-select.js';
import { Button } from '../ui/button.js';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '../ui/form.js';
import { Indicator } from '../ui/indicator.js';

interface BusinessLedgerRecordsFilterFormProps {
  filter: BusinessTransactionsFilter;
  setFilter: (filter: BusinessTransactionsFilter) => void;
  closeModal: () => void;
  single?: boolean;
}

function BusinessLedgerRecordsFilterForm({
  filter,
  setFilter,
  closeModal,
  single = false,
}: BusinessLedgerRecordsFilterFormProps): ReactElement {
  const { userContext } = useContext(UserContext);
  const form = useForm<BusinessTransactionsFilter>({
    defaultValues: {
      ...filter,
      // Seeded into the form rather than only into the input's `value`: the select
      // rendered the default owner as selected while the form field stayed undefined,
      // so submitting without touching it dropped the owner from the filter.
      ownerIds:
        filter.ownerIds ??
        (userContext?.context.adminBusinessId ? [userContext.context.adminBusinessId] : undefined),
    },
  });
  const { control, handleSubmit } = form;
  const { selectableBusinesses: businesses, fetching: businessesLoading } = useGetBusinesses();
  const {
    selectableAdminBusinesses: owners,
    fetching: ownersLoading,
    soleAdminBusinessId,
  } = useGetAdminBusinesses();

  // A single owner is not a choice: pre-select it so the (disabled) input and the
  // submitted filter agree — a disabled field never fires onChange to sync itself.
  useEffect(() => {
    if (soleAdminBusinessId) {
      form.setValue('ownerIds', [soleAdminBusinessId]);
    }
  }, [soleAdminBusinessId, form]);

  const onSubmit: SubmitHandler<BusinessTransactionsFilter> = data => {
    setFilter(data);
    closeModal();
  };

  function clearFilter(): void {
    setFilter({
      businessIDs: single ? filter.businessIDs : undefined,
    });
    closeModal();
  }

  return (
    <>
      {businessesLoading ? <div>{t('Loading...')}</div> : <div />}
      <Form {...form}>
        <form onSubmit={handleSubmit(onSubmit)}>
          {!single && (
            <>
              <FormField
                name="ownerIds"
                control={control}
                defaultValue={filter.ownerIds}
                render={({ field }): ReactElement => (
                  <FormItem>
                    <FormLabel>{t('Owners')}</FormLabel>
                    <FormControl>
                      <NegatableMultiSelect
                        ref={field.ref}
                        onBlur={field.onBlur}
                        options={owners}
                        value={soleAdminBusinessId ? [soleAdminBusinessId] : (field.value ?? [])}
                        onValueChange={field.onChange}
                        loading={ownersLoading}
                        disabled={!!soleAdminBusinessId}
                        placeholder={t('Scroll to see all options')}
                        aria-label={t('Owners')}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                name="businessIDs"
                control={control}
                defaultValue={filter.businessIDs}
                render={({ field }): ReactElement => (
                  <FormItem>
                    <FormLabel>{t('Businesses')}</FormLabel>
                    <FormControl>
                      <NegatableMultiSelect
                        ref={field.ref}
                        onBlur={field.onBlur}
                        options={businesses}
                        value={field.value ?? []}
                        onValueChange={field.onChange}
                        loading={businessesLoading}
                        placeholder={t('Scroll to see all options')}
                        aria-label={t('Businesses')}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </>
          )}
          <FormField
            name="fromDate"
            control={control}
            defaultValue={filter.fromDate}
            rules={{
              pattern: {
                value: TIMELESS_DATE_REGEX,
                message: t('Date must be in format yyyy-mm-dd'),
              },
            }}
            render={({ field, fieldState }): ReactElement => (
              <FormItem>
                <FormLabel htmlFor="from-date">{t('From Date')}</FormLabel>
                <FormControl>
                  <DatePickerInput
                    id="from-date"
                    value={field.value ?? undefined}
                    onChange={date => {
                      if (date !== field.value) field.onChange(date);
                    }}
                    aria-invalid={!!fieldState.error}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            name="toDate"
            control={control}
            defaultValue={filter.toDate}
            rules={{
              pattern: {
                value: TIMELESS_DATE_REGEX,
                message: t('Date must be in format yyyy-mm-dd'),
              },
            }}
            render={({ field, fieldState }): ReactElement => (
              <FormItem>
                <FormLabel htmlFor="to-date">{t('To Date')}</FormLabel>
                <FormControl>
                  <DatePickerInput
                    id="to-date"
                    value={field.value ?? undefined}
                    onChange={date => {
                      if (date !== field.value) field.onChange(date);
                    }}
                    aria-invalid={!!fieldState.error}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          {!single && (
            <FormField
              name="type"
              control={control}
              defaultValue={null}
              render={({ field }): ReactElement => (
                <FormItem>
                  <FormLabel>{t('Type')}</FormLabel>
                  <FormControl>
                    <ComboBox
                      {...field}
                      onChange={value => field.onChange(value === 'NULL' ? null : value)}
                      data={[
                        { value: 'NULL', label: t('All') },
                        { value: 'BUSINESS', label: t('Business') },
                        { value: 'TAX_CATEGORY', label: t('Tax Category') },
                      ]}
                      formPart
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
          <div className="flex justify-center mt-5 gap-3">
            <button
              type="submit"
              className="text-white bg-indigo-500 border-0 py-2 px-8 focus:outline-hidden hover:bg-indigo-600 rounded-sm text-lg"
            >
              {t('Filter')}
            </button>
            <button
              type="button"
              className="text-white bg-orange-500 border-0 py-2 px-8 focus:outline-hidden hover:bg-orange-600 rounded-sm text-lg"
              onClick={clearFilter}
            >
              {t('Clear')}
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
      </Form>
    </>
  );
}

interface BusinessLedgerRecordsFilterProps {
  filter: BusinessTransactionsFilter;
  setFilter: (filter: BusinessTransactionsFilter) => void;
}

export function BusinessLedgerRecordsFilters({
  filter,
  setFilter,
}: BusinessLedgerRecordsFilterProps): ReactElement {
  const [opened, setOpened] = useState(false);
  const [isFiltered, setIsFiltered] = useState(!isObjectEmpty(filter));
  const { get, set } = useUrlQuery();

  function isFilterApplied(filter: BusinessTransactionsFilter): boolean {
    const changed = Object.entries(filter ?? {}).filter(
      ([_key, value]) => value !== undefined && Array.isArray(value) && value.length > 0,
    );
    return changed.length > 0;
  }

  function onSetFilter(newFilter: BusinessTransactionsFilter): void {
    if (newFilter.fromDate?.trim() === '') newFilter.fromDate = undefined;
    if (newFilter.toDate?.trim() === '') newFilter.toDate = undefined;
    // looks for actual changes before triggering update
    if (!equal(newFilter, filter)) {
      setFilter(newFilter);
      setIsFiltered(isFilterApplied(newFilter));
    }
  }

  // update url on filter change
  useEffect(() => {
    const newFilter = encodeFilters(filter);
    const oldFilter = get('ledgerRecordsFilters');
    if (newFilter !== oldFilter) {
      set('ledgerRecordsFilters', newFilter);
    }
  }, [filter, get, set]);

  return (
    <>
      <PopUpModal opened={opened} onClose={(): void => setOpened(false)}>
        <BusinessLedgerRecordsFilterForm
          single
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
    </>
  );
}
