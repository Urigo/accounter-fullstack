import type { ReactElement } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  NetSuiteDueRule,
  NetSuiteExpenseTarget,
  NetSuiteFormRecord,
  NetSuitePayIn,
} from '../../../gql/schema-types.js';
import { useSaveNetSuiteSettings } from '../../../hooks/use-netsuite-settings.js';
import { t } from '../../../i18n/index.js';
import {
  FormPanel,
  FormPanelForm,
  FormSection,
  FULL_ROW,
  SwitchField,
  SwitchList,
} from '../../common/form-panel/index.js';
import { ChoiceField, CodeField, RecordField } from './fields.js';
import {
  accountOptions,
  bookingSchema,
  formChoices,
  PAYABLE_ACCOUNT_TYPES,
  taxCodeOptions,
  toBookingInput,
  type Account,
  type BookingValues,
  type NetSuiteForm,
  type TaxCode,
} from './settings-model.js';

export const TARGET_LABELS: Record<NetSuiteExpenseTarget, string> = {
  [NetSuiteExpenseTarget.ExpenseReport]: t('An expense report of the employee'),
  [NetSuiteExpenseTarget.JournalEntry]: t('A journal entry'),
};

const DUE_RULE_LABELS: Record<NetSuiteDueRule, string> = {
  [NetSuiteDueRule.SameDay]: t('On the date of the report'),
  [NetSuiteDueRule.NetDays]: t('A number of days after it'),
  [NetSuiteDueRule.NextMonthDay]: t('On a day of the next month'),
};

/** What the business does when an expense was approved: where, how and when it is paid back. */
export function BookingPanel({
  values,
  accounts,
  taxCodes,
  forms,
  subsidiaries,
  localCurrency,
  onClose,
  onSaved,
}: {
  values: BookingValues;
  accounts: readonly Account[];
  taxCodes: readonly TaxCode[];
  forms: readonly NetSuiteForm[];
  subsidiaries: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  localCurrency: string;
  onClose: () => void;
  onSaved: () => void;
}): ReactElement {
  const { fetching, saveNetSuiteSettings } = useSaveNetSuiteSettings();
  const form = useForm<BookingValues>({
    resolver: zodResolver(bookingSchema),
    defaultValues: values,
  });
  const { control } = form;
  const [subsidiaryId, target, dueRule] = useWatch({
    control,
    name: ['subsidiaryId', 'expenseTarget', 'dueRule'],
  });

  async function save(next: BookingValues): Promise<void> {
    if (await saveNetSuiteSettings(toBookingInput(next))) {
      onSaved();
      onClose();
    }
  }

  return (
    <FormPanel
      onClose={onClose}
      title={t('How expenses go to NetSuite')}
      description={t('What was already sent stays as it is.')}
      size="lg"
    >
      <FormPanelForm form={form} onSubmit={save} saving={fetching}>
        <FormSection title={t('The record')}>
          <ChoiceField
            control={control}
            name="expenseTarget"
            label={t('Approved expenses become')}
            choices={TARGET_LABELS}
          />
          <RecordField
            control={control}
            name="subsidiaryId"
            label={t('Subsidiary')}
            emptyLabel={t('The one of each employee')}
            options={subsidiaries.map(({ id, name }) => ({ value: id, label: name }))}
            description={t('Whose books this business is. Only its records are read.')}
          />
          <RecordField
            control={control}
            name="employeePayableAccountId"
            label={t('Account that owes employees')}
            emptyLabel={
              target === NetSuiteExpenseTarget.ExpenseReport
                ? t("NetSuite's own choice")
                : t('Not chosen')
            }
            options={accountOptions(accounts, {
              types: PAYABLE_ACCOUNT_TYPES,
              subsidiaryId,
              keepId: values.employeePayableAccountId,
            })}
            description={t('Such as Accounts Payable Employees, so that they show in the aging.')}
          />
          <RecordField
            control={control}
            name="excessAccountId"
            label={t('Account of excess expenses')}
            emptyLabel={t('Nothing is moved')}
            options={accountOptions(accounts, {
              exceptTypes: [...PAYABLE_ACCOUNT_TYPES, 'AcctRec', 'Bank'],
              subsidiaryId,
              keepId: values.excessAccountId,
            })}
            description={t('Where the part of a trip above the tax ceilings is moved to.')}
          />
          <SwitchList className={FULL_ROW}>
            <SwitchField
              control={control}
              name="approveOnSend"
              label={t('Straight into the books')}
              description={t(
                'An approval in Accounter is enough. Otherwise a record waits for an approval in NetSuite too.',
              )}
            />
          </SwitchList>
        </FormSection>
        <FormSection
          title={t('VAT')}
          description={t('Used where a type of expense has no tax code of its own.')}
        >
          <RecordField
            control={control}
            name="tripTaxCodeId"
            label={t('Tax code of trips')}
            emptyLabel={t('None')}
            options={taxCodeOptions(taxCodes, { subsidiaryId, keepId: values.tripTaxCodeId })}
            description={t('Expenses abroad have no VAT to claim in Israel.')}
          />
          <RecordField
            control={control}
            name="localTaxCodeId"
            label={t('Tax code of office expenses')}
            emptyLabel={t('None')}
            options={taxCodeOptions(taxCodes, { subsidiaryId, keepId: values.localTaxCodeId })}
            description={t('Such as the one of petty cash.')}
          />
        </FormSection>
        <FormSection title={t('Paying employees back')}>
          <ChoiceField
            control={control}
            name="dueRule"
            label={t('Due')}
            choices={DUE_RULE_LABELS}
          />
          {dueRule === NetSuiteDueRule.SameDay ? (
            <div />
          ) : (
            <CodeField
              control={control}
              name="dueValue"
              label={dueRule === NetSuiteDueRule.NetDays ? t('Days') : t('Day of the month')}
              description={
                dueRule === NetSuiteDueRule.NextMonthDay
                  ? t('Such as the day salaries are paid.')
                  : undefined
              }
            />
          )}
          <ChoiceField
            control={control}
            name="payIn"
            label={t('Currency')}
            choices={{
              [NetSuitePayIn.Local]: t('Everything in {currency}', { currency: localCurrency }),
              [NetSuitePayIn.Spent]: t('What they spent, a record for each currency'),
            }}
          />
          <CodeField
            control={control}
            name="rateMarkup"
            inputMode="decimal"
            label={t('Percent added to the exchange rate')}
            description={t(
              '0 converts with the representative rate of the day of the expense. Some businesses add a little, for what the card of the employee charged.',
            )}
          />
        </FormSection>
        <FormSection
          title={t('Forms in NetSuite')}
          description={t(
            'The form of a record decides which fields NetSuite keeps. The Israeli forms keep the number of receipts, which the detailed VAT file needs.',
          )}
        >
          <RecordField
            control={control}
            name="expenseReportFormId"
            label={t('Form of expense reports')}
            {...formChoices(forms, NetSuiteFormRecord.ExpenseReport)}
          />
          <RecordField
            control={control}
            name="journalFormId"
            label={t('Form of journal entries')}
            {...formChoices(forms, NetSuiteFormRecord.JournalEntry)}
          />
        </FormSection>
      </FormPanelForm>
    </FormPanel>
  );
}

/** When a report sent today would be due, in words */
export function dueRuleText(dueRule: NetSuiteDueRule, dueValue: number | null | undefined): string {
  switch (dueRule) {
    case NetSuiteDueRule.SameDay:
      return t('On the date of the report');
    case NetSuiteDueRule.NetDays:
      return dueValue === 1
        ? t('A day after the date of the report')
        : t('{count} days after the date of the report', { count: dueValue ?? 0 });
    case NetSuiteDueRule.NextMonthDay:
      return t('On day {day} of the next month', { day: dueValue ?? 1 });
  }
}
