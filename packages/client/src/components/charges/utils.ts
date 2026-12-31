import type { ChargeType } from '../../helpers/index.js';

export function shouldHaveVat(chargeType: ChargeType): boolean {
  switch (chargeType) {
    case 'BusinessTripCharge':
    case 'DividendCharge':
    case 'ConversionCharge':
    case 'SalaryCharge':
    case 'InternalTransferCharge':
    case 'BankDepositCharge':
    case 'ForeignSecuritiesCharge':
    case 'CreditcardBankCharge':
      return false;
  }
  return true;
}

export function shouldHaveCounterparty(chargeType: ChargeType): boolean {
  switch (chargeType) {
    case 'BusinessTripCharge':
    case 'DividendCharge':
    case 'ConversionCharge':
    case 'SalaryCharge':
    case 'InternalTransferCharge':
      return false;
  }
  return true;
}

/**
 * Whether a row says who was paid or who paid. A trip's charge needs no counterparty, but one that
 * has it, such as an expense an employee paid, shows it.
 */
export function showsCounterparty(chargeType: ChargeType, counterparty: unknown): boolean {
  return (
    shouldHaveCounterparty(chargeType) || (chargeType === 'BusinessTripCharge' && !!counterparty)
  );
}

export function shouldHaveTaxCategory(chargeType: ChargeType): boolean {
  switch (chargeType) {
    case 'DividendCharge':
    case 'InternalTransferCharge':
    case 'SalaryCharge':
    case 'BankDepositCharge':
    case 'ForeignSecuritiesCharge':
      return false;
  }
  return true;
}
