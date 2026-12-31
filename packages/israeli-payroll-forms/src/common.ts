import type { Validator } from './validate.js';

/** `YYYY-MM-DD` */
export type IsoDate = string;
/** `YYYY-MM` */
export type YearMonth = string;

export interface Address {
  street?: string;
  houseNumber?: string;
  city?: string;
  zipCode?: string;
}

/** The employer as most forms show it. */
export interface EmployerDetails {
  name: string;
  /** תיק ניכויים: 9 digits starting with 9. */
  deductionFileNumber: string;
  /** ח.פ / ע.מ, 9 digits with a check digit. */
  companyId?: string;
  address?: Address;
  phone?: string;
  email?: string;
}

export type Gender = 'male' | 'female';
export type MaritalStatus = 'single' | 'married' | 'divorced' | 'widowed' | 'separated';

export const GENDER_LABELS: Record<Gender, string> = { male: 'זכר', female: 'נקבה' };
export const MARITAL_STATUS_LABELS: Record<MaritalStatus, string> = {
  single: 'רווק/ה',
  married: 'נשוי/אה',
  divorced: 'גרוש/ה',
  widowed: 'אלמן/ה',
  separated: 'פרוד/ה',
};

export function formatAddress(address: Address | undefined): string {
  if (!address) return '';
  const street = [address.street, address.houseNumber].filter(Boolean).join(' ');
  return [street, address.city, address.zipCode].filter(Boolean).join(', ');
}

export function fullName(person: { firstName: string; lastName: string }): string {
  return `${person.firstName} ${person.lastName}`.trim();
}

export function validateAddress(v: Validator, address: Address | undefined, path: string): void {
  if (address === undefined) return;
  if (!v.object(address, path)) return;
  v.text(address.street, `${path}.street`, { required: false });
  v.text(address.houseNumber, `${path}.houseNumber`, { required: false });
  v.text(address.city, `${path}.city`, { required: false });
  v.digits(address.zipCode, `${path}.zipCode`, { min: 5, max: 7 }, { required: false });
}

export function validateEmployer(
  v: Validator,
  employer: EmployerDetails | undefined,
  path = 'employer',
): void {
  if (!v.object(employer, path)) return;
  v.text(employer.name, `${path}.name`);
  v.deductionFile(employer.deductionFileNumber, `${path}.deductionFileNumber`);
  v.israeliId(employer.companyId, `${path}.companyId`, { required: false });
  validateAddress(v, employer.address, `${path}.address`);
  v.text(employer.phone, `${path}.phone`, { required: false });
}

/** Sums the numbers that are present. */
export function sum(values: (number | undefined | null)[]): number {
  return Math.round(values.reduce<number>((total, value) => total + (value ?? 0), 0) * 100) / 100;
}
