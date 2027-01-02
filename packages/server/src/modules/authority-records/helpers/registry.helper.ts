/**
 * The record the Companies Registrar publishes about a corporation, as the details of a
 * snapshot. This is the one source Accounter reads by itself: it is open data.
 */
import type { IsraeliCorporation } from '../../app-providers/israeli-corporations-registry.js';
import type { FactRow, SnapshotRows } from './rows.helper.js';

export const COMPANY_REGISTRY_VIEW = 'COMPANY_REGISTRY_RECORD';

function addressLine(address: IsraeliCorporation['address']): string | null {
  if (!address) return null;
  const street = [address.street, address.houseNumber].filter(Boolean).join(' ');
  const line = [street, address.city, address.zipCode, address.country]
    .map(part => (part == null ? '' : String(part).trim()))
    .filter(Boolean)
    .join(', ');
  return line || null;
}

/** The details of the record, one per row. A detail the registrar leaves empty has no row. */
export function registryFacts(corporation: IsraeliCorporation): FactRow[] {
  const details: Array<[string, string | number | null | undefined]> = [
    ['registry_name', corporation.name],
    ['registry_english_name', corporation.englishName],
    ['registry_status', corporation.status],
    ['registry_sub_status', corporation.subStatus],
    ['registry_corporation_type', corporation.corporationType],
    ['registry_limit_type', corporation.limitType],
    ['registry_registration_date', corporation.registrationDate],
    ['registry_last_annual_report', corporation.lastAnnualReport],
    ['registry_violations', corporation.violations],
    ['registry_address', addressLine(corporation.address)],
    ['registry_purpose', corporation.purpose],
  ];
  return details
    .map(([key, value]) => ({ key, value: value == null ? '' : String(value).trim() }))
    .filter(detail => detail.value)
    .map(detail => ({ ...detail, validFrom: null }));
}

export function registryRows(corporation: IsraeliCorporation, asOfDate: string): SnapshotRows {
  return {
    asOfDate,
    printedTotals: null,
    balanceLines: [],
    events: [],
    filings: [],
    notices: [],
    facts: registryFacts(corporation),
  };
}

/** Whether the record says something else than the details that are stored. */
export function registryChanged(
  stored: ReadonlyArray<Pick<FactRow, 'key' | 'value'>>,
  fetched: ReadonlyArray<Pick<FactRow, 'key' | 'value'>>,
): boolean {
  if (stored.length !== fetched.length) return true;
  const known = new Map(stored.map(fact => [fact.key, fact.value]));
  return fetched.some(fact => known.get(fact.key) !== fact.value);
}
