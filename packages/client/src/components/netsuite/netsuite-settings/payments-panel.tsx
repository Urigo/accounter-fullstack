import type { ReactElement } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { MasavTextEncoding, NetSuiteFormRecord } from '../../../gql/schema-types.js';
import { useSaveNetSuiteSettings } from '../../../hooks/use-netsuite-settings.js';
import { t } from '../../../i18n/index.js';
import { FormPanel, FormPanelForm, FormSection } from '../../common/form-panel/index.js';
import { ChoiceField, CodeField, RecordField } from './fields.js';
import {
  accountOptions,
  formChoices,
  PAYABLE_ACCOUNT_TYPES,
  PAYMENT_ACCOUNT_TYPES,
  paymentsSchema,
  toPaymentsInput,
  type Account,
  type NetSuiteForm,
  type PaymentsValues,
} from './settings-model.js';

/** By the names NetSuite's own file generator has for them. */
export const TEXT_ENCODING_LABELS: Record<MasavTextEncoding, string> = {
  [MasavTextEncoding.Masav_7Bit]: t('MASAV'),
  [MasavTextEncoding.Cp862]: t('Hebrew DOS-862'),
  [MasavTextEncoding.Windows_1255]: t('Hebrew Windows-1255'),
  [MasavTextEncoding.Utf_8]: 'UTF-8',
};

/** What the payments to vendors and employees are made from, and how the bank knows the business. */
export function PaymentsPanel({
  values,
  accounts,
  forms,
  subsidiaryId,
  onClose,
  onSaved,
}: {
  values: PaymentsValues;
  accounts: readonly Account[];
  forms: readonly NetSuiteForm[];
  subsidiaryId: string | null;
  onClose: () => void;
  onSaved: () => void;
}): ReactElement {
  const { fetching, saveNetSuiteSettings } = useSaveNetSuiteSettings();
  const form = useForm<PaymentsValues>({
    resolver: zodResolver(paymentsSchema),
    defaultValues: values,
  });
  const { control } = form;

  async function save(next: PaymentsValues): Promise<void> {
    if (await saveNetSuiteSettings(toPaymentsInput(next))) {
      onSaved();
      onClose();
    }
  }

  return (
    <FormPanel onClose={onClose} title={t('Payments')} size="lg">
      <FormPanelForm form={form} onSubmit={save} saving={fetching}>
        <FormSection title={t('Accounts')}>
          <RecordField
            control={control}
            name="paymentAccountId"
            label={t('Pay from')}
            options={accountOptions(accounts, {
              types: PAYMENT_ACCOUNT_TYPES,
              subsidiaryId,
              keepId: values.paymentAccountId,
            })}
            description={t(
              'The bank account, or a clearing account: then the bank shows one line for the whole batch. NetSuite pays only from accounts of the type Bank or Credit Card.',
            )}
          />
          <RecordField
            control={control}
            name="vendorPayableAccountId"
            label={t('Account that owes vendors')}
            emptyLabel={t('All of them')}
            options={accountOptions(accounts, {
              types: PAYABLE_ACCOUNT_TYPES,
              subsidiaryId,
              keepId: values.vendorPayableAccountId,
            })}
            description={t('Shows only the open bills of this account.')}
          />
        </FormSection>
        <FormSection
          title={t('MASAV')}
          description={t(
            'The codes MASAV gave the business. One that pays only through the site of its bank may have none: ask the bank what to write.',
          )}
        >
          <CodeField
            control={control}
            name="masavInstitutionCode"
            label={t('Institution code')}
            description={t('8 digits. In NetSuite: {name}', { name: 'IL EFT Subject' })}
          />
          <CodeField
            control={control}
            name="masavSenderCode"
            label={t('Sender code')}
            description={t('5 digits. In NetSuite: {name}', { name: 'IL EFT Institute' })}
          />
          <ChoiceField
            control={control}
            name="masavTextEncoding"
            label={t('File encoding')}
            choices={TEXT_ENCODING_LABELS}
            description={t(
              'How Hebrew names are written in the file. Banks differ: if yours shows the names garbled, choose another one.',
            )}
          />
        </FormSection>
        <FormSection
          title={t('Forms in NetSuite')}
          description={t(
            'On the Israeli form, each payment shows the name of its batch and the tax withheld.',
          )}
        >
          <RecordField
            control={control}
            name="paymentFormId"
            label={t('Form of bill payments')}
            {...formChoices(forms, NetSuiteFormRecord.BillPayment)}
          />
        </FormSection>
      </FormPanelForm>
    </FormPanel>
  );
}
