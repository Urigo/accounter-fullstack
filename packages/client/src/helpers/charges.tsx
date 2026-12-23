import type { ReactElement } from 'react';
import {
  ArrowRightLeft,
  Coins,
  CreditCard,
  Gift,
  Globe,
  PiggyBank,
  Plane,
  Receipt,
  Scale,
  TrendingUpDown,
  Wallet,
} from 'lucide-react';
import type { ChargeType as ChargeTypeInput } from '@/gql/graphql';
import { t } from '../i18n/index.js';

export type ChargeType =
  | 'CommonCharge'
  | 'BusinessTripCharge'
  | 'DividendCharge'
  | 'ConversionCharge'
  | 'SalaryCharge'
  | 'InternalTransferCharge'
  | 'MonthlyVatCharge'
  | 'BankDepositCharge'
  | 'ForeignSecuritiesCharge'
  | 'CreditcardBankCharge'
  | 'FinancialCharge';

export const CHARGE_TYPE_NAME: Record<ChargeType, string> = {
  CommonCharge: t('Common'),
  BusinessTripCharge: t('Business Trip'),
  DividendCharge: t('Dividend'),
  ConversionCharge: t('Conversion'),
  SalaryCharge: t('Salary'),
  InternalTransferCharge: t('Internal Transfer'),
  MonthlyVatCharge: t('Monthly VAT'),
  BankDepositCharge: t('Bank Deposit'),
  ForeignSecuritiesCharge: t('Foreign Securities'),
  CreditcardBankCharge: t('Credit Card Bank Charge'),
  FinancialCharge: t('Financial Charge'),
};

export const getChargeTypeName = (type?: ChargeType): string =>
  type && type in CHARGE_TYPE_NAME ? CHARGE_TYPE_NAME[type] : t('Unknown');

const ICON_MAP: Record<ChargeType, ReactElement> = {
  CommonCharge: <Coins />,
  BusinessTripCharge: <Plane />,
  DividendCharge: <Gift />,
  ConversionCharge: <Globe />,
  SalaryCharge: <Wallet />,
  InternalTransferCharge: <ArrowRightLeft />,
  MonthlyVatCharge: <Receipt />,
  BankDepositCharge: <PiggyBank />,
  ForeignSecuritiesCharge: <TrendingUpDown />,
  CreditcardBankCharge: <CreditCard />,
  FinancialCharge: <Scale />,
};

export const getChargeTypeIcon = (type?: ChargeType): ReactElement =>
  type && type in ICON_MAP ? ICON_MAP[type] : <Coins />;

export function getChargeTypeInputValue(type: ChargeType): ChargeTypeInput {
  switch (type) {
    case 'CommonCharge':
      return 'COMMON';
    case 'BusinessTripCharge':
      return 'BUSINESS_TRIP';
    case 'DividendCharge':
      return 'DIVIDEND';
    case 'ConversionCharge':
      return 'CONVERSION';
    case 'SalaryCharge':
      return 'PAYROLL';
    case 'InternalTransferCharge':
      return 'INTERNAL';
    case 'MonthlyVatCharge':
      return 'VAT';
    case 'BankDepositCharge':
      return 'BANK_DEPOSIT';
    case 'ForeignSecuritiesCharge':
      return 'FOREIGN_SECURITIES';
    case 'CreditcardBankCharge':
      return 'CREDITCARD_BANK';
    case 'FinancialCharge':
      return 'FINANCIAL';
    default:
      throw new Error(`Unsupported charge type: ${type}`);
  }
}
