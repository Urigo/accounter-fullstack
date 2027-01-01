import { endOfYear, startOfQuarter, startOfYear, subDays, subYears } from 'date-fns';
import {
  ChargeFilterType,
  ChargeSortByField,
  ChargeType,
  FinancialAccountType,
  MissingChargeInfo,
} from '../../../gql/graphql.js';
import { formatTimelessDateString, type TimelessDateString } from '../../../helpers/dates.js';
import { t } from '../../../i18n/index.js';
import type { ChargeFilterFormValues } from './schema.js';

export const chargesTypeFilterOptions: Array<{ label: string; value: ChargeFilterType }> = [
  { label: t('All'), value: ChargeFilterType.All },
  { label: t('Income'), value: ChargeFilterType.Income },
  { label: t('Expense'), value: ChargeFilterType.Expense },
];

export const chargeTypeNameOptions: Array<{ label: string; value: ChargeType }> = [
  { label: t('Bank Deposit'), value: ChargeType.BankDeposit },
  { label: t('Business Trip'), value: ChargeType.BusinessTrip },
  { label: t('Common'), value: ChargeType.Common },
  { label: t('Conversion'), value: ChargeType.Conversion },
  { label: t('Credit Card Bank'), value: ChargeType.CreditcardBank },
  { label: t('Dividend'), value: ChargeType.Dividend },
  { label: t('Financial'), value: ChargeType.Financial },
  { label: t('Foreign Securities'), value: ChargeType.ForeignSecurities },
  { label: t('Internal Transfer'), value: ChargeType.Internal },
  { label: t('Monthly VAT'), value: ChargeType.Vat },
  { label: t('Salary'), value: ChargeType.Payroll },
];

/** What a charge can be missing, as its validation reports it; in the order the badges show it. */
export const missingInfoOptions: Array<{ label: string; value: MissingChargeInfo }> = [
  { label: t('Counterparty'), value: MissingChargeInfo.Counterparty },
  { label: t('Documents'), value: MissingChargeInfo.Documents },
  { label: t('Transactions'), value: MissingChargeInfo.Transactions },
  { label: t('Description'), value: MissingChargeInfo.Description },
  { label: t('Tags'), value: MissingChargeInfo.Tags },
  { label: t('VAT'), value: MissingChargeInfo.Vat },
  { label: t('Tax Category'), value: MissingChargeInfo.TaxCategory },
  { label: t('Bank Deposit'), value: MissingChargeInfo.BankDeposit },
];

export const sortFieldOptions: Array<{ label: string; value: ChargeSortByField }> = [
  { label: t('Date'), value: ChargeSortByField.Date },
  { label: t('Amount'), value: ChargeSortByField.Amount },
  { label: t('Abs Amount'), value: ChargeSortByField.AbsAmount },
  { label: t('Business Trip'), value: ChargeSortByField.BusinessTrip },
  { label: t('Traveller'), value: ChargeSortByField.TripTraveller },
];

export const ACCOUNT_TYPE_LABELS: Record<FinancialAccountType, string> = {
  [FinancialAccountType.BankAccount]: t('Bank Accounts'),
  [FinancialAccountType.CreditCard]: t('Credit Cards'),
  [FinancialAccountType.CryptoWallet]: t('Crypto Wallets'),
  [FinancialAccountType.BankDepositAccount]: t('Bank Deposits'),
  [FinancialAccountType.ForeignSecurities]: t('Foreign Securities'),
};

export const ACCOUNT_TYPE_ORDER: readonly string[] = [
  ACCOUNT_TYPE_LABELS[FinancialAccountType.BankAccount],
  ACCOUNT_TYPE_LABELS[FinancialAccountType.CreditCard],
  ACCOUNT_TYPE_LABELS[FinancialAccountType.BankDepositAccount],
  ACCOUNT_TYPE_LABELS[FinancialAccountType.ForeignSecurities],
  ACCOUNT_TYPE_LABELS[FinancialAccountType.CryptoWallet],
];

type DateRange = { fromAnyDate?: TimelessDateString; toAnyDate?: TimelessDateString };

export type DatePreset = { label: string; range: () => DateRange };

export const DATE_PRESETS: DatePreset[] = [
  {
    label: t('Last 30 days'),
    range: (): DateRange => ({
      fromAnyDate: formatTimelessDateString(subDays(new Date(), 30)),
      toAnyDate: formatTimelessDateString(new Date()),
    }),
  },
  {
    label: t('This quarter'),
    range: (): DateRange => ({
      fromAnyDate: formatTimelessDateString(startOfQuarter(new Date())),
      toAnyDate: formatTimelessDateString(new Date()),
    }),
  },
  {
    label: t('This year'),
    range: (): DateRange => ({
      fromAnyDate: formatTimelessDateString(startOfYear(new Date())),
      toAnyDate: formatTimelessDateString(new Date()),
    }),
  },
  {
    label: t('Last year'),
    range: (): DateRange => {
      const lastYear = subYears(new Date(), 1);
      return {
        fromAnyDate: formatTimelessDateString(startOfYear(lastYear)),
        toAnyDate: formatTimelessDateString(endOfYear(lastYear)),
      };
    },
  },
  {
    label: t('No range'),
    range: (): DateRange => ({ fromAnyDate: undefined, toAnyDate: undefined }),
  },
];

/** Every filter key the form owns, with nothing set. */
export function buildEmptyFormValues(): ChargeFilterFormValues {
  return {
    sortBy: { field: ChargeSortByField.Date, asc: false },
    chargesType: ChargeFilterType.All,
  };
}

/**
 * The values a fresh, unfiltered visit starts from — also the target of the
 * "Reset" button, which is why this is derived in one place rather than inlined.
 */
export function buildDefaultFormValues({
  adminBusinessId,
  withDefaultDateRange,
}: {
  adminBusinessId?: string | null;
  withDefaultDateRange: boolean;
}): ChargeFilterFormValues {
  return {
    ...buildEmptyFormValues(),
    byOwners: adminBusinessId ? [adminBusinessId] : undefined,
    // Screens where the date range is optional (e.g. missing-info charges) start
    // unbounded, so old unresolved charges aren't hidden by a default "last year" window.
    ...(withDefaultDateRange
      ? {
          fromAnyDate: formatTimelessDateString(subYears(new Date(), 1)),
          toAnyDate: formatTimelessDateString(new Date()),
        }
      : {}),
  };
}
