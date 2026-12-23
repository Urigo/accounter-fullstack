import { useEffect, type ReactElement } from 'react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { graphql } from 'react-relay';
import { FinancialAccountType, type UpdateTransactionInput } from '../../../gql/graphql.js';
import {
  relevantDataPicker,
  TIMELESS_DATE_REGEX,
  type MakeBoolean,
} from '../../../helpers/index.js';
import { useGetBusinesses } from '../../../hooks/use-get-businesses.js';
import { useUpdateTransaction } from '../../../hooks/use-update-transaction.js';
import { t } from '../../../i18n/index.js';
import type { EditTransactionQuery } from '../../../relay/__generated__/EditTransactionQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { AccounterSpinner } from '../../ui/accounter-spinner.js';
import { Button } from '../../ui/button.js';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../ui/form.js';
import { Switch } from '../../ui/switch.js';
import { ComboBox, DatePickerInput, SimpleGrid } from '../index.js';

const editTransactionQuery = graphql`
  query EditTransactionQuery($transactionIDs: [UUID!]!) {
    transactionsByIDs(transactionIDs: $transactionIDs) {
      id
      counterparty {
        id
        name
      }
      effectiveDate
      isFee
      account {
        id
        name
        type
      }
    }
  }
`;

type Props = {
  transactionID: string;
  onDone?: () => void;
  onChange: () => void;
};

export const EditTransaction = ({ transactionID, onDone, onChange }: Props): ReactElement => {
  const { data: transactionData, fetching: fetchingTransaction } =
    useFormQuery<EditTransactionQuery>(editTransactionQuery, { transactionIDs: [transactionID] });

  const transaction = transactionData?.transactionsByIDs?.[0];
  const formManager = useForm<UpdateTransactionInput>({
    defaultValues: transaction ?? ({} as UpdateTransactionInput),
  });

  // Ensure the form is hydrated once the data arrives
  useEffect(() => {
    if (transaction) formManager.reset(transaction);
  }, [transaction, formManager]);

  const {
    control,
    handleSubmit,
    formState: { dirtyFields: dirtyChargeFields },
  } = formManager;

  const { updateTransaction, fetching: isUpdating } = useUpdateTransaction();

  const onTransactionSubmit: SubmitHandler<UpdateTransactionInput> = data => {
    if (!transaction) {
      return;
    }

    const dataToUpdate = relevantDataPicker(data, dirtyChargeFields as MakeBoolean<typeof data>);
    onDone?.();
    if (dataToUpdate && Object.keys(dataToUpdate).length > 0) {
      updateTransaction({
        transactionId: transaction.id,
        fields: dataToUpdate,
      }).then(onChange);
    }
  };

  const { selectableBusinesses: businesses, fetching: fetchingBusinesses } = useGetBusinesses();

  return (
    <>
      {fetchingTransaction && <AccounterSpinner className="my-5 self-center" />}
      {!fetchingTransaction && transaction && (
        <Form {...formManager}>
          <form onSubmit={handleSubmit(onTransactionSubmit)}>
            <div className="flex-row px-10 h-max justify-start block">
              <SimpleGrid cols={3}>
                <FormField
                  name="counterpartyId"
                  control={control}
                  defaultValue={transaction.counterparty?.id}
                  rules={{
                    minLength: { value: 2, message: t('Minimum 2 characters') },
                  }}
                  render={({ field }): ReactElement => (
                    <FormItem className="flex flex-col">
                      <FormLabel>{t('Counterparty')}</FormLabel>
                      <ComboBox
                        {...field}
                        data={businesses}
                        value={field.value ?? undefined}
                        disabled={fetchingBusinesses}
                        placeholder={t('Select counterparty')}
                        formPart
                      />
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {transaction?.account.type === FinancialAccountType.CreditCard ? (
                  <FormField
                    name="effectiveDate"
                    control={control}
                    rules={{
                      pattern: {
                        value: TIMELESS_DATE_REGEX,
                        message: t('Date must be in format yyyy-mm-dd'),
                      },
                    }}
                    render={({ field, fieldState }): ReactElement => (
                      <FormItem>
                        <FormLabel htmlFor="transaction-effective-date">
                          {t('Effective Date')}
                        </FormLabel>
                        <FormControl>
                          <DatePickerInput
                            id="transaction-effective-date"
                            onChange={date => {
                              if (date !== field.value) field.onChange(date);
                            }}
                            value={field.value ?? undefined}
                            aria-invalid={!!fieldState.error}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ) : (
                  // oxlint-disable-next-line react/jsx-no-useless-fragment
                  <></>
                )}
                <FormField
                  name="isFee"
                  control={control}
                  defaultValue={transaction.isFee}
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-sm">
                      <div className="space-y-0.5">
                        <FormLabel>{t('Fee Transaction')}</FormLabel>
                      </div>
                      <FormControl>
                        <Switch checked={field.value === true} onCheckedChange={field.onChange} />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </SimpleGrid>
            </div>
            <div className="mt-10 mb-5 flex justify-center gap-5">
              <Button
                type="submit"
                onClick={(): (() => void) => handleSubmit(onTransactionSubmit)}
                className="mt-8"
                disabled={isUpdating || Object.keys(dirtyChargeFields).length === 0}
              >
                {t('Accept')}
              </Button>
              <Button type="button" variant="outline" className="mt-8" onClick={onDone}>
                {t('Cancel')}
              </Button>
            </div>
          </form>
        </Form>
      )}
    </>
  );
};
