import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ClassificationHistoryProvider } from '../../financial-entities/providers/classification-history.provider.js';
import { SortCodesProvider } from '../providers/sort-codes.provider.js';
import type { sort_code_tax_treatment } from '../types.js';

export type SortCodeTaxTreatment = sort_code_tax_treatment;

/**
 * The tax treatment of the sort codes of the standard Israeli chart of accounts, the numbers the
 * tax computation used before the treatment moved onto the tenant's own sort codes (#5137).
 *
 * Only a suggestion: a sort code added without a treatment of its own gets the one of its key here.
 * The tax computation never reads this; it reads `sort_codes.tax_treatment`.
 */
export const STANDARD_SORT_CODE_TAX_TREATMENTS: ReadonlyMap<number, SortCodeTaxTreatment> = new Map<
  number,
  SortCodeTaxTreatment
>([
  [922, 'NON_DEDUCTIBLE_RND'],
  [931, 'RESERVES'],
  [945, 'BUSINESS_TRIPS'],
  [990, 'NONTAXABLE_LINKAGE'],
  [991, 'REGULAR_RATE_INCOME'],
]);

/** The suggested tax treatment of a new sort code with this key, or null. */
export function standardSortCodeTaxTreatment(key: number): SortCodeTaxTreatment | null {
  return STANDARD_SORT_CODE_TAX_TREATMENTS.get(key) ?? null;
}

/** The keys of the sort codes that have each tax treatment. A treatment no sort code has is empty. */
export type SortCodeTaxTreatments = Readonly<Record<SortCodeTaxTreatment, ReadonlySet<number>>>;

export function groupSortCodeTaxTreatments(
  sortCodes: readonly { key: number; tax_treatment: SortCodeTaxTreatment | null }[],
): SortCodeTaxTreatments {
  const treatments: Record<SortCodeTaxTreatment, Set<number>> = {
    BUSINESS_TRIPS: new Set(),
    NONTAXABLE_LINKAGE: new Set(),
    NON_DEDUCTIBLE_RND: new Set(),
    REGULAR_RATE_INCOME: new Set(),
    RESERVES: new Set(),
    RND_DEPRECIATION: new Set(),
  };
  for (const { key, tax_treatment } of sortCodes) {
    if (tax_treatment) {
      treatments[tax_treatment].add(key);
    }
  }
  return treatments;
}

/**
 * The tax treatments of the sort codes of the business the request acts on. With `year`, the ones
 * they had in that tax year (`classification-history.helper.ts`); the current ones otherwise.
 */
export async function getSortCodeTaxTreatments(
  injector: Injector,
  /** whose sort codes; the logged-in owner's when omitted */
  ownerIdOverride?: string,
  year?: number,
): Promise<SortCodeTaxTreatments> {
  const ownerId =
    ownerIdOverride ?? (await injector.get(AdminContextProvider).getVerifiedAdminContext()).ownerId;
  const sortCodes = await injector.get(SortCodesProvider).getSortCodesByOwnerIdLoader.load(ownerId);
  if (year == null) {
    return groupSortCodeTaxTreatments(sortCodes);
  }
  const timeline = await injector.get(ClassificationHistoryProvider).getTimeline();
  return groupSortCodeTaxTreatments(timeline.sortCodesAt(sortCodes, year));
}
