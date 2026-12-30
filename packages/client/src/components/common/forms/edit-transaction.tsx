import type { ReactElement } from 'react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { graphql } from 'react-relay';
import { FinancialAccountType } from '../../../gql/graphql.js';
import type { UpdateTransactionInput } from '../../../gql/schema-types.js';
import {
  formatTimelessDate,
  relevantDataPicker,
  TIMELESS_DATE_REGEX,
  type MakeBoolean,
} from '../../../helpers/index.js';
import { useGetBusinesses } from '../../../hooks/use-get-businesses.js';
import { useUpdateTransaction } from '../../../hooks/use-update-transaction.js';
import { t } from '../../../i18n/index.js';
import type { EditTransactionQuery } from '../../../relay/__generated__/EditTransactionQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../ui/form.js';
import {
  FormPanelForm,
  FormPanelPlaceholder,
  FormSection,
  FULL_ROW,
  SwitchField,
  SwitchList,
} from '../form-panel/index.js';
import { ComboBox, DatePickerInput } from '../index.js';

const editTransactionQuery = graphql`
  query EditTransactionQuery($transactionIDs: [UUID!]!) {
    transactionsByIDs(transactionIDs: $transactionIDs) {
      id
      counterparty {
        id
        name
      }
      amount {
        raw
        formatted
        currency
      }
      sourceDescription
      eventDate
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
  onDone: () => void;
  onChange: () => void;
};

export const EditTransaction = ({ transactionID, onDone, onChange }: Props): ReactElement => {
  const { data, fetching } = useFormQuery<EditTransactionQuery>(editTransactionQuery, {
    transactionIDs: [transactionID],
  });
  const transaction = data?.transactionsByIDs?.[0];

  return transaction ? (
    <EditTransactionForm transaction={transaction} onDone={onDone} onChange={onChange} />
  ) : (
    <FormPanelPlaceholder failed={!fetching} />
  );
};

function EditTransactionForm({
  transaction,
  onDone,
  onChange,
}: Omit<Props, 'transactionID'> & {
  transaction: EditTransactionQuery['response']['transactionsByIDs'][number];
}): ReactElement {
  const form = useForm<UpdateTransactionInput>({
    defaultValues: {
      counterpartyId: transaction.counterparty?.id,
      effectiveDate: transaction.effectiveDate,
      isFee: transaction.isFee,
    },
  });
  const {
    control,
    formState: { dirtyFields },
  } = form;

  const { updateTransaction, fetching: saving } = useUpdateTransaction();
  const { selectableBusinesses: businesses, fetching: fetchingBusinesses } = useGetBusinesses();

  const onSubmit: SubmitHandler<UpdateTransactionInput> = async data => {
    const fields = relevantDataPicker(data, dirtyFields as MakeBoolean<typeof data>);
    if (fields && Object.keys(fields).length > 0) {
      const updated = await updateTransaction({ transactionId: transaction.id, fields });
      if (!updated) {
        // The hook has reported it: the form stays open with what was entered.
        return;
      }
      onChange();
    }
    onDone();
  };

  return (
    <FormPanelForm form={form} onSubmit={onSubmit} saving={saving}>
      <div className="flex items-start justify-between gap-4 py-6">
        <div className="min-w-0 space-y-1">
          <p className="font-medium wrap-anywhere">
            <bdi>{transaction.sourceDescription || t('No description')}</bdi>
          </p>
          <p className="text-sm text-hc-fg-2">
            <bdi>{formatTimelessDate(transaction.eventDate)}</bdi>
            {' · '}
            <bdi>{transaction.account.name}</bdi>
          </p>
        </div>
        <p dir="ltr" className="shrink-0 text-lg font-semibold tabular-nums">
          {transaction.amount.formatted}
        </p>
      </div>

      <FormSection title={t('Details')}>
        <FormField
          name="counterpartyId"
          control={control}
          rules={{
            minLength: { value: 2, message: t('Minimum 2 characters') },
          }}
          render={({ field }): ReactElement => (
            <FormItem className={FULL_ROW}>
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
        {transaction.account.type === FinancialAccountType.CreditCard && (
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
              <FormItem className={FULL_ROW}>
                <FormLabel>{t('Effective Date')}</FormLabel>
                <FormControl>
                  <DatePickerInput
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
        )}
        <SwitchList className={FULL_ROW}>
          <SwitchField control={control} name="isFee" label={t('Fee Transaction')} />
        </SwitchList>
      </FormSection>
    </FormPanelForm>
  );
}
