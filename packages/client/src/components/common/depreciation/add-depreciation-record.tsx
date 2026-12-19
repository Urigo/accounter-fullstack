import { useContext, useEffect, useState, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { Controller, useForm, type SubmitHandler } from 'react-hook-form';
import { useQuery } from 'urql';
import {
  AllDepreciationCategoriesDocument,
  Currency,
  type InsertDepreciationRecordInput,
} from '../../../gql/graphql.js';
import { TIMELESS_DATE_REGEX } from '../../../helpers/index.js';
import { useAddDepreciationRecord } from '../../../hooks/use-add-depreciation-record.js';
import { t } from '../../../i18n/index.js';
import { UserContext } from '../../../providers/index.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { NumberInput } from '../../common/inputs/number-input.js';
import { Button } from '../../ui/button.js';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../ui/form.js';
import { LoadingOverlay } from '../../ui/overlay.js';
import { CurrencyInput, DatePickerInput, Tooltip } from '../index.js';
import { PopUpModal } from '../modals/modal.js';
import { AssetAccountInput } from './asset-account-input.js';
import { depreciationCategoryLabel } from './depreciation-category-label.js';
import { depreciationTypes } from './index.js';

export function AddDepreciationRecord(props: {
  chargeId: string;
  onAdd?: () => void;
}): ReactElement {
  const { chargeId, onAdd } = props;
  const [opened, setOpened] = useState(false);

  return (
    <>
      <Tooltip content={t('Add Depreciation Record')}>
        <Button
          variant="outline"
          size="icon"
          className="size-7.5"
          onClick={event => {
            event.stopPropagation();
            setOpened(true);
          }}
        >
          <Plus className="size-5" />
        </Button>
      </Tooltip>
      {opened && (
        <ModalContent
          chargeId={chargeId}
          opened={opened}
          close={() => setOpened(false)}
          onAdd={onAdd}
        />
      )}
    </>
  );
}

type ModalProps = {
  opened: boolean;
  close: () => void;
  onAdd?: () => void;
  chargeId: string;
};

function ModalContent({ chargeId, opened, close, onAdd }: ModalProps): ReactElement {
  const form = useForm<InsertDepreciationRecordInput>({
    defaultValues: { chargeId },
  });
  const { control, handleSubmit, watch } = form;
  const [fetching, setFetching] = useState(false);
  const { userContext } = useContext(UserContext);
  const localCurrency = (userContext?.context.defaultLocalCurrency as Currency) ?? Currency.Ils;
  const currency = watch('currency');
  const isForeignCurrency = !!currency && currency !== localCurrency;

  const [{ data, fetching: fetchingCategories }] = useQuery({
    query: AllDepreciationCategoriesDocument,
  });

  const { addDepreciationRecord, fetching: addingInProcess } = useAddDepreciationRecord();

  const onSubmit: SubmitHandler<InsertDepreciationRecordInput> = data => {
    const fields = {
      ...data,
      // a local cost override only applies to an asset paid for in a foreign currency
      localAmount: isForeignCurrency ? (data.localAmount ?? null) : null,
    };
    addDepreciationRecord({ fields }).then(() => {
      onAdd?.();
      close();
    });
  };

  const categories =
    data?.depreciationCategories?.map(category => ({
      value: category.id,
      label: depreciationCategoryLabel(category),
    })) ?? [];

  useEffect(() => {
    if (fetchingCategories || addingInProcess) setFetching(true);
    else setFetching(false);
  }, [fetchingCategories, addingInProcess]);

  return (
    <PopUpModal
      opened={opened}
      onClose={close}
      title={t('Add Depreciation Record')}
      withCloseButton
    >
      <div>
        <Form {...form}>
          <form onSubmit={handleSubmit(onSubmit)}>
            <FormField
              name="activationDate"
              control={control}
              rules={{
                pattern: {
                  value: TIMELESS_DATE_REGEX,
                  message: t('Date must be in format yyyy-mm-dd'),
                },
              }}
              render={({ field, fieldState }): ReactElement => (
                <FormItem className="h-min">
                  <FormLabel htmlFor="activation-date">{t('Activation Date')}</FormLabel>
                  <FormControl>
                    <DatePickerInput
                      id="activation-date"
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
            <Controller
              name="amount"
              control={control}
              render={({ field: amountField, fieldState: amountFieldState }): ReactElement => (
                <Controller
                  name="currency"
                  control={control}
                  render={({
                    field: currencyCodeField,
                    fieldState: currencyCodeFieldState,
                  }): ReactElement => (
                    <CurrencyInput
                      {...amountField}
                      value={amountField.value ?? undefined}
                      error={
                        amountFieldState.error?.message || currencyCodeFieldState.error?.message
                      }
                      label={t('Amount')}
                      currencyCodeProps={{ ...currencyCodeField, label: t('Currency') }}
                    />
                  )}
                />
              )}
            />
            {isForeignCurrency && (
              <Controller
                name="localAmount"
                control={control}
                render={({ field, fieldState }): ReactElement => (
                  <div className="mt-2">
                    <NumberInput
                      {...field}
                      value={field.value ?? undefined}
                      onChange={value => field.onChange(value ?? null)}
                      label={t('{currency} cost (override)', { currency: localCurrency })}
                      placeholder={t('Converted automatically')}
                      thousandSeparator=","
                      decimalScale={2}
                      min={0}
                      hideControls
                      error={fieldState.error?.message}
                    />
                    <p className="text-muted-foreground mt-1 text-xs">
                      {t(
                        'Leave empty to convert at the Bank of Israel rate of the activation date',
                      )}
                    </p>
                  </div>
                )}
              />
            )}
            <Controller
              name="categoryId"
              control={control}
              render={({ field, fieldState }): ReactElement => (
                <ComboBox
                  {...field}
                  disabled={fetchingCategories}
                  data={categories}
                  label={t('Category')}
                  placeholder={t('Scroll to see all options')}
                  error={fieldState.error?.message}
                />
              )}
            />
            <Controller
              name="assetTaxCategoryId"
              control={control}
              render={({ field }): ReactElement => (
                <div className="mt-2">
                  <AssetAccountInput value={field.value} onChange={field.onChange} />
                </div>
              )}
            />
            <Controller
              name="type"
              control={control}
              render={({ field, fieldState }): ReactElement => (
                <ComboBox
                  {...field}
                  data={depreciationTypes}
                  value={field.value}
                  label={t('Type')}
                  placeholder={t('Scroll to see all options')}
                  error={fieldState.error?.message}
                />
              )}
            />

            <div className="flex justify-center mt-5 gap-3">
              <button
                type="submit"
                className="text-white bg-indigo-500 border-0 py-2 px-8 focus:outline-hidden hover:bg-indigo-600 rounded-sm text-lg"
              >
                {t('Add')}
              </button>
            </div>
          </form>
        </Form>
      </div>
      <LoadingOverlay visible={addingInProcess || fetching} blur={1} />
    </PopUpModal>
  );
}
