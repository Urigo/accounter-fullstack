import { z } from 'zod';
import {
  MasavTextEncoding,
  NetSuiteDueRule,
  NetSuiteExpenseTarget,
  NetSuiteFormRecord,
  NetSuitePayIn,
  type NetSuiteSettingsInput,
} from '../../../gql/schema-types.js';
import { isolated, t } from '../../../i18n/index.js';

/** The settings of the NetSuite connection as the forms edit them, and the lists they choose from. */

export type Account = {
  readonly id: string;
  readonly number: string | null | undefined;
  readonly name: string;
  readonly type: string | null | undefined;
  readonly subsidiaryIds: readonly string[];
  readonly isInactive: boolean;
};

export type TaxCode = {
  readonly id: string;
  readonly name: string;
  readonly rate: number | null | undefined;
  /** The subsidiaries that can use it on what they buy */
  readonly subsidiaryIds: readonly string[];
  readonly isInactive: boolean;
};

export type NetSuiteForm = {
  readonly id: string;
  readonly name: string;
  readonly recordType: NetSuiteFormRecord;
  /** Made with it while no form is chosen */
  readonly isDefault: boolean;
};

type Option = { value: string; label: string; description?: string };

/** NetSuite's account types that a payment can come from, the way the server checks them */
export const PAYMENT_ACCOUNT_TYPES: readonly string[] = ['Bank', 'CredCard'];
export const PAYABLE_ACCOUNT_TYPES: readonly string[] = ['AcctPay'];
/** Those that what companies of a group owe each other is kept on */
export const GROUP_ACCOUNT_TYPES: readonly string[] = [
  'AcctRec',
  'AcctPay',
  'OthCurrAsset',
  'OthAsset',
  'OthCurrLiab',
  'LongTermLiab',
];

/** `2010 Payable Employees`: the number is what bookkeepers look for */
export function accountLabel({ number, name }: Pick<Account, 'number' | 'name'>): string {
  return isolated(number && !name.startsWith(number) ? `${number} ${name}` : name);
}

/** The accounts to choose from: those in use, of the given types, that the subsidiary has. */
export function accountOptions(
  accounts: readonly Account[],
  {
    types,
    exceptTypes,
    subsidiaryId,
    keepId,
  }: {
    types?: readonly string[];
    exceptTypes?: readonly string[];
    subsidiaryId?: string | null;
    /** Stays in the list whatever it is, so that what was chosen before still shows */
    keepId?: string | null;
  } = {},
): Option[] {
  return accounts
    .filter(
      ({ id, type, isInactive, subsidiaryIds }) =>
        id === keepId ||
        (!isInactive &&
          (!types || types.includes(type ?? '')) &&
          !exceptTypes?.includes(type ?? '') &&
          (!subsidiaryId || subsidiaryIds.length === 0 || subsidiaryIds.includes(subsidiaryId))),
    )
    .map(account => ({ value: account.id, label: accountLabel(account) }));
}

/** `ILT 18%`, unless its name says the rate already */
export function taxCodeLabel({ name, rate }: Pick<TaxCode, 'name' | 'rate'>): string {
  return isolated(rate == null || name.includes(`${rate}%`) ? name : `${name} (${rate}%)`);
}

/** The tax codes to choose from: NetSuite refuses one that is not for the subsidiary. */
export function taxCodeOptions(
  taxCodes: readonly TaxCode[],
  {
    subsidiaryId,
    keepId,
  }: {
    subsidiaryId?: string | null;
    /** Stays in the list whatever it is, so that what was chosen before still shows */
    keepId?: string | null;
  } = {},
): Option[] {
  return taxCodes
    .filter(
      ({ id, isInactive, subsidiaryIds }) =>
        id === keepId ||
        (!isInactive &&
          (subsidiaryId ? subsidiaryIds.includes(subsidiaryId) : subsidiaryIds.length > 0)),
    )
    .map(taxCode => ({ value: taxCode.id, label: taxCodeLabel(taxCode) }));
}

/** The forms that a kind of record can be made with, and what it means when none is chosen */
export function formChoices(
  forms: readonly NetSuiteForm[],
  recordType: NetSuiteFormRecord,
): { options: Option[]; emptyLabel: string } {
  const own = forms.filter(form => form.recordType === recordType);
  const automatic = own.find(({ isDefault }) => isDefault);
  return {
    options: own.map(({ id, name }) => ({ value: id, label: isolated(name) })),
    emptyLabel: automatic
      ? t('Automatic: {name}', { name: isolated(automatic.name) })
      : t("NetSuite's own choice"),
  };
}

/** The form that was chosen, unless NetSuite no longer has it: then none counts as chosen. */
export function chosenFormId(
  forms: readonly NetSuiteForm[],
  id: string | null | undefined,
): string | null {
  return forms.some(form => form.id === id) ? (id ?? null) : null;
}

const optionalId = z.string().nullable();

export const bookingSchema = z
  .object({
    expenseTarget: z.enum(NetSuiteExpenseTarget),
    subsidiaryId: optionalId,
    employeePayableAccountId: optionalId,
    excessAccountId: optionalId,
    tripTaxCodeId: optionalId,
    localTaxCodeId: optionalId,
    approveOnSend: z.boolean(),
    dueRule: z.enum(NetSuiteDueRule),
    dueValue: z.string().trim(),
    payIn: z.enum(NetSuitePayIn),
    rateMarkup: z
      .string()
      .trim()
      .refine(value => isBetween(value || '0', -10, 10), t('Between -10 and 10 percent')),
    expenseReportFormId: optionalId,
    journalFormId: optionalId,
  })
  .refine(
    ({ expenseTarget, employeePayableAccountId }) =>
      expenseTarget !== NetSuiteExpenseTarget.JournalEntry || !!employeePayableAccountId,
    {
      path: ['employeePayableAccountId'],
      message: t('A journal entry needs the account that owes employees'),
    },
  )
  .refine(
    ({ dueRule, dueValue }) =>
      dueRule !== NetSuiteDueRule.NetDays || (isWhole(dueValue) && isBetween(dueValue, 0, 365)),
    { path: ['dueValue'], message: t('A number of days from 0 to 365') },
  )
  .refine(
    ({ dueRule, dueValue }) =>
      dueRule !== NetSuiteDueRule.NextMonthDay || (isWhole(dueValue) && isBetween(dueValue, 1, 31)),
    { path: ['dueValue'], message: t('A day of the month, from 1 to 31') },
  );

export type BookingValues = z.infer<typeof bookingSchema>;

function isWhole(value: string): boolean {
  return /^\d+$/.test(value);
}

function isBetween(value: string, min: number, max: number): boolean {
  const number = Number(value);
  return value !== '' && number >= min && number <= max;
}

type BookingSettings = {
  readonly [Key in Exclude<keyof BookingValues, 'dueValue' | 'rateMarkup'>]:
    BookingValues[Key] | undefined;
} & {
  readonly dueValue: number | null | undefined;
  readonly rateMarkup: number;
  readonly forms: readonly NetSuiteForm[];
};

export function toBookingValues(settings: BookingSettings): BookingValues {
  return {
    expenseTarget: settings.expenseTarget ?? NetSuiteExpenseTarget.ExpenseReport,
    subsidiaryId: settings.subsidiaryId ?? null,
    employeePayableAccountId: settings.employeePayableAccountId ?? null,
    excessAccountId: settings.excessAccountId ?? null,
    tripTaxCodeId: settings.tripTaxCodeId ?? null,
    localTaxCodeId: settings.localTaxCodeId ?? null,
    approveOnSend: settings.approveOnSend ?? false,
    dueRule: settings.dueRule ?? NetSuiteDueRule.SameDay,
    dueValue: settings.dueValue == null ? '' : String(settings.dueValue),
    payIn: settings.payIn ?? NetSuitePayIn.Local,
    rateMarkup: String(settings.rateMarkup),
    expenseReportFormId: chosenFormId(settings.forms, settings.expenseReportFormId),
    journalFormId: chosenFormId(settings.forms, settings.journalFormId),
  };
}

export function toBookingInput(values: BookingValues): NetSuiteSettingsInput {
  return {
    ...values,
    dueValue: values.dueRule === NetSuiteDueRule.SameDay ? null : Number(values.dueValue),
    rateMarkup: Number(values.rateMarkup || 0),
  };
}

export const paymentsSchema = z.object({
  paymentAccountId: optionalId,
  vendorPayableAccountId: optionalId,
  paymentFormId: optionalId,
  masavInstitutionCode: z
    .string()
    .trim()
    .regex(/^(?:\d{8})?$/, t('The code has 8 digits')),
  masavSenderCode: z
    .string()
    .trim()
    .regex(/^(?:\d{5})?$/, t('The code has 5 digits')),
  masavTextEncoding: z.enum(MasavTextEncoding),
});

export type PaymentsValues = z.infer<typeof paymentsSchema>;

export function toPaymentsInput(values: PaymentsValues): NetSuiteSettingsInput {
  return {
    ...values,
    masavInstitutionCode: values.masavInstitutionCode || null,
    masavSenderCode: values.masavSenderCode || null,
  };
}
