import { useEffect, useState, type ReactElement } from 'react';
import { Check, Edit } from 'lucide-react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { useQuery } from 'urql';
import {
  AllDepreciationCategoriesDocument,
  DepreciationRecordRowFieldsFragmentDoc,
  type UpdateDepreciationRecordInput,
} from '../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../gql/index.js';
import {
  formatTimelessDate,
  relevantDataPicker,
  TIMELESS_DATE_REGEX,
  type MakeBoolean,
} from '../../../helpers/index.js';
import { useUpdateDepreciationRecord } from '../../../hooks/use-update-depreciation-record.js';
import { t } from '../../../i18n/index.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { NumberInput } from '../../common/inputs/number-input.js';
import { Button } from '../../ui/button.js';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../ui/form.js';
import { TableCell, TableRow } from '../../ui/table.js';
import { CurrencyInput, DatePickerInput, Tooltip } from '../index.js';
import { AssetAccountInput } from './asset-account-input.js';
import { DeleteDepreciationRecord } from './delete-depreciation-record.js';
import { depreciationCategoryLabel } from './depreciation-category-label.js';
import { depreciationTypes } from './index.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment DepreciationRecordRowFields on DepreciationRecord {
    id
    amount {
      currency
      formatted
      raw
    }
    localAmount {
      currency
      formatted
      raw
    }
    localAmountOverride
    assetTaxCategory {
      id
      name
    }
    exchangeRate
    exchangeRateDate
    activationDate
    category {
      id
      name
      percentage
    }
    type
    charge {
      id
      totalAmount {
        currency
        formatted
        raw
      }
    }
  }
`;

interface Props {
  data: FragmentType<typeof DepreciationRecordRowFieldsFragmentDoc>;
  onChange?: () => void;
}

export const DepreciationRow = ({ data, onChange }: Props): ReactElement => {
  const depreciationRecord = getFragmentData(DepreciationRecordRowFieldsFragmentDoc, data);
  const [isEditMode, setIsEditMode] = useState(false);

  const [{ data: categoriesData, fetching: fetchingCategories }, fetchCategories] = useQuery({
    query: AllDepreciationCategoriesDocument,
    pause: true,
  });

  const form = useForm<UpdateDepreciationRecordInput>({
    defaultValues: {
      id: depreciationRecord.id,
    },
  });
  const {
    control,
    handleSubmit,
    watch,
    formState: { dirtyFields },
  } = form;

  const recordCurrency =
    depreciationRecord.amount?.currency ?? depreciationRecord.charge.totalAmount?.currency;
  const localCurrency = depreciationRecord.localAmount?.currency;
  const currency = watch('currency') ?? recordCurrency;
  // the local cost override applies to an asset paid for in a foreign currency
  const showLocalAmountOverride =
    depreciationRecord.localAmountOverride != null ||
    (!!currency && !!localCurrency && currency !== localCurrency);

  const { updateDepreciationRecord, fetching: updatingInProcess } = useUpdateDepreciationRecord();

  const onSubmit: SubmitHandler<UpdateDepreciationRecordInput> = data => {
    const dataToUpdate = relevantDataPicker(data, dirtyFields as MakeBoolean<typeof data>);
    if (dataToUpdate && Object.keys(dataToUpdate).length > 0) {
      updateDepreciationRecord({
        fields: { ...data, id: depreciationRecord.id },
      }).then(() => {
        onChange?.();
        setIsEditMode(false);
      });
    }
  };

  const categories = categoriesData?.depreciationCategories.map(category => ({
    value: category.id,
    label: depreciationCategoryLabel(category),
  }));

  useEffect(() => {
    if (isEditMode && !categoriesData) fetchCategories();
  }, [isEditMode, categoriesData, fetchCategories]);

  return (
    <Form {...form}>
      <TableRow key={depreciationRecord.id}>
        <TableCell>
          <form id={`form ${depreciationRecord.id}`} onSubmit={handleSubmit(onSubmit)}>
            {isEditMode ? (
              <FormField
                name="amount"
                control={control}
                render={({ field: amountField, fieldState: amountFieldState }): ReactElement => (
                  <FormField
                    name="currency"
                    control={control}
                    render={({
                      field: currencyCodeField,
                      fieldState: currencyCodeFieldState,
                    }): ReactElement => (
                      <CurrencyInput
                        {...amountField}
                        defaultValue={
                          depreciationRecord.amount?.raw ??
                          depreciationRecord.charge.totalAmount?.raw
                        }
                        value={amountField.value ?? undefined}
                        error={
                          amountFieldState.error?.message || currencyCodeFieldState.error?.message
                        }
                        label={t('Amount')}
                        currencyCodeProps={{
                          ...currencyCodeField,
                          label: t('Currency'),
                          defaultValue:
                            depreciationRecord.amount?.currency ??
                            depreciationRecord.charge.totalAmount?.currency,
                        }}
                      />
                    )}
                  />
                )}
              />
            ) : (
              <div>
                {depreciationRecord.amount?.formatted ??
                  depreciationRecord.charge.totalAmount?.formatted}
              </div>
            )}
            {isEditMode && showLocalAmountOverride && (
              <FormField
                name="localAmount"
                control={control}
                defaultValue={depreciationRecord.localAmountOverride ?? undefined}
                render={({ field, fieldState }): ReactElement => (
                  <div className="mt-2">
                    <NumberInput
                      {...field}
                      form={`form ${depreciationRecord.id}`}
                      value={field.value ?? undefined}
                      // an emptied field clears the override
                      onChange={value => field.onChange(value ?? null)}
                      label={t('{currency} cost (override)', {
                        currency: localCurrency ?? t('Local'),
                      })}
                      placeholder={t('Converted automatically')}
                      thousandSeparator=","
                      decimalScale={2}
                      min={0}
                      hideControls
                      error={fieldState.error?.message}
                    />
                  </div>
                )}
              />
            )}
            {!isEditMode && depreciationRecord.localAmount && (
              <LocalCost
                localAmount={depreciationRecord.localAmount.formatted}
                isOverride={depreciationRecord.localAmountOverride != null}
                exchangeRate={depreciationRecord.exchangeRate}
                exchangeRateDate={depreciationRecord.exchangeRateDate}
              />
            )}
          </form>
        </TableCell>
        <TableCell>
          <div className="flex flex-col gap-2 justify-center">
            {isEditMode ? (
              <FormField
                name="activationDate"
                control={control}
                defaultValue={depreciationRecord.activationDate}
                rules={{
                  pattern: {
                    value: TIMELESS_DATE_REGEX,
                    message: t('Date must be in format yyyy-mm-dd'),
                  },
                }}
                render={({ field, fieldState }): ReactElement => (
                  <FormItem>
                    <FormLabel htmlFor={`activation-date-${depreciationRecord.id}`}>
                      {t('Activation Date')}
                    </FormLabel>
                    <FormControl>
                      <DatePickerInput
                        id={`activation-date-${depreciationRecord.id}`}
                        form={`form ${depreciationRecord.id}`}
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
            ) : (
              <div>{formatTimelessDate(depreciationRecord.activationDate)}</div>
            )}
          </div>
        </TableCell>
        <TableCell>
          {isEditMode ? (
            <FormField
              name="categoryId"
              control={control}
              render={({ field }): ReactElement => (
                <FormItem>
                  <FormLabel>{t('Category')}</FormLabel>
                  <FormControl>
                    <ComboBox
                      {...field}
                      form={`form ${depreciationRecord.id}`}
                      disabled={fetchingCategories}
                      data={categories ?? []}
                      placeholder={t('Scroll to see all options')}
                      formPart
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          ) : (
            <div>{depreciationCategoryLabel(depreciationRecord.category)}</div>
          )}
          {isEditMode ? (
            <FormField
              name="assetTaxCategoryId"
              control={control}
              defaultValue={depreciationRecord.assetTaxCategory?.id ?? undefined}
              render={({ field }): ReactElement => (
                <div className="mt-2">
                  <AssetAccountInput
                    value={field.value}
                    // the default option clears the record's own account
                    onChange={field.onChange}
                    form={`form ${depreciationRecord.id}`}
                  />
                </div>
              )}
            />
          ) : (
            depreciationRecord.assetTaxCategory && (
              <div className="text-muted-foreground text-xs">
                Asset account: {depreciationRecord.assetTaxCategory.name}
              </div>
            )
          )}
        </TableCell>
        <TableCell>
          {isEditMode ? (
            <FormField
              name="type"
              control={control}
              render={({ field }): ReactElement => (
                <FormItem>
                  <FormLabel>{t('Type')}</FormLabel>
                  <FormControl>
                    <ComboBox
                      {...field}
                      form={`form ${depreciationRecord.id}`}
                      data={depreciationTypes}
                      value={field.value}
                      placeholder={t('Scroll to see all options')}
                      formPart
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          ) : (
            <div>{depreciationRecord.type}</div>
          )}
        </TableCell>
        <TableCell>
          <Tooltip content={t('Edit')}>
            <Button
              disabled={updatingInProcess || fetchingCategories}
              variant={isEditMode ? 'default' : 'outline'}
              size="icon"
              className="size-7.5"
              onClick={(event): void => {
                event.stopPropagation();
                setIsEditMode(curr => !curr);
              }}
            >
              <Edit className="size-5" />
            </Button>
          </Tooltip>
          {isEditMode && (
            <Tooltip content={t('Confirm Changes')}>
              <Button
                type="submit"
                form={`form ${depreciationRecord.id}`}
                variant="outline"
                size="icon"
                className="size-7.5 text-green-500"
              >
                <Check className="size-5" />
              </Button>
            </Tooltip>
          )}

          <DeleteDepreciationRecord
            depreciationRecordId={depreciationRecord.id}
            onDelete={onChange}
          />
        </TableCell>
      </TableRow>
    </Form>
  );
};

/** The local cost of an asset paid for in a foreign currency, or overridden */
function LocalCost({
  localAmount,
  isOverride,
  exchangeRate,
  exchangeRateDate,
}: {
  localAmount: string;
  isOverride: boolean;
  exchangeRate?: number | null;
  exchangeRateDate?: Parameters<typeof formatTimelessDate>[0] | null;
}): ReactElement | null {
  if (isOverride) {
    return (
      <div className="text-muted-foreground text-xs">
        {t('Cost: {amount} (override)', { amount: localAmount })}
      </div>
    );
  }
  if (exchangeRate == null) {
    return null;
  }
  return (
    <div className="text-muted-foreground text-xs">
      {exchangeRateDate
        ? t('Cost: {amount} (at {rate} on {date})', {
            amount: localAmount,
            rate: exchangeRate,
            date: formatTimelessDate(exchangeRateDate),
          })
        : t('Cost: {amount} (at {rate})', { amount: localAmount, rate: exchangeRate })}
    </div>
  );
}
