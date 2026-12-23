import { useContext, useMemo } from 'react';
import { useQuery } from 'urql';
import { BusinessYearRangeDocument, type BusinessYearRangeQuery } from '../gql/graphql.js';
import { getMembershipRole } from '../helpers/memberships.js';
import { getUrqlClient } from '../providers/urql.js';
import { UserContext, type UserInfo } from '../providers/user-provider.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query BusinessYearRange {
    adminContext {
      id
      initialAccounterYear
      dateEstablished
    }
  }
`;

/**
 * The first year offered when the business has neither `initialAccounterYear` nor
 * `dateEstablished`, or they can't be read. The report screens' long-standing lower bound.
 */
export const FALLBACK_MIN_YEAR = 2010;

/** The roles the `adminContext` query admits: anyone else gets the fallback without a request */
const ADMIN_CONTEXT_ROLES = new Set(['business_owner', 'accountant']);

/** An inclusive range of calendar years */
export interface YearBounds {
  minYear: number;
  maxYear: number;
}

type AdminContextYears = Partial<
  Pick<BusinessYearRangeQuery['adminContext'], 'initialAccounterYear' | 'dateEstablished'>
>;

function yearOf(date: string | null | undefined): number | null {
  const year = date ? Number(date.slice(0, 4)) : Number.NaN;
  return Number.isInteger(year) && year > 0 ? year : null;
}

/**
 * The years a business has data for: from the year it started using Accounter (else the year it was
 * established, else {@link FALLBACK_MIN_YEAR}) to the current calendar year. A first year after
 * the current one (a business set up ahead of time) is pulled back to it, so the range is never
 * empty.
 */
export function getBusinessYearRange(
  adminContext: AdminContextYears | null | undefined,
  currentYear: number = new Date().getFullYear(),
): YearBounds {
  const firstYear =
    adminContext?.initialAccounterYear ??
    yearOf(adminContext?.dateEstablished) ??
    FALLBACK_MIN_YEAR;
  return { minYear: Math.min(firstYear, currentYear), maxYear: currentYear };
}

/**
 * `defaults` with either side replaced by an override. An override that crosses the other side must
 * not leave an empty range: the maximum is raised to the minimum.
 */
export function resolveYearBounds(
  defaults: YearBounds,
  overrides: Partial<YearBounds> = {},
): YearBounds {
  const minYear = overrides.minYear ?? defaults.minYear;
  return { minYear, maxYear: Math.max(overrides.maxYear ?? defaults.maxYear, minYear) };
}

/**
 * `bounds` widened to include each of `years` (nullish entries are skipped). Years already in use,
 * e.g. a linked `?year=` or a comparison year, stay listed even outside the business's range, so a
 * select never renders blank and a linked view never silently changes.
 */
export function includeYears(
  bounds: YearBounds,
  years: Iterable<number | null | undefined>,
): YearBounds {
  let { minYear, maxYear } = bounds;
  for (const year of years) {
    if (year != null && Number.isInteger(year)) {
      minYear = Math.min(minYear, year);
      maxYear = Math.max(maxYear, year);
    }
  }
  return { minYear, maxYear };
}

/** Every year of `bounds`, latest first: the options of a year select */
export function listYearsLatestFirst({ minYear, maxYear }: YearBounds): number[] {
  return Array.from({ length: Math.max(maxYear - minYear + 1, 0) }, (_, index) => maxYear - index);
}

/** Whether the year range is read for this user context: see {@link useBusinessYearRange}. */
function readsYearRange(context: UserInfo['context'] | undefined): boolean {
  const scope = context?.activeReadScope ?? [];
  const role = getMembershipRole(context, scope[0]);
  return scope.length === 1 && !!role && ADMIN_CONTEXT_ROLES.has(role);
}

/**
 * Reads the year range before a tab that shows it opens, for a tab prefetch. The answer stays in
 * the lookup cache (`lookupCacheExchange`), where the tab's `useBusinessYearRange` finds it; a
 * cached answer costs no request. Null when the year range is not read for this context.
 */
export function prefetchBusinessYearRange(
  context: UserInfo['context'] | undefined,
): Promise<unknown> | null {
  // The app's client: the provider hands out the same one.
  return readsYearRange(context)
    ? getUrqlClient().query(BusinessYearRangeDocument, {}).toPromise()
    : null;
}

/**
 * The default year range of the active business, for year pickers: see {@link getBusinessYearRange}.
 *
 * It is read only for a single-business read scope, in which the user's role admits the
 * `adminContext` query. In a wider scope the server's admin context is the user's primary business,
 * which need not cover the others, so the range falls back to {@link FALLBACK_MIN_YEAR}. So it does
 * while loading, and when the read fails: the bounds only limit what a picker offers, so a failure
 * is not worth a toast.
 *
 * The current year is taken on every render, not once, so a tab left open over New Year moves on.
 */
export function useBusinessYearRange(): YearBounds & { fetching: boolean } {
  const { userContext } = useContext(UserContext);
  const pause = !readsYearRange(userContext?.context);

  const [{ data, fetching }] = useQuery({ query: BusinessYearRangeDocument, pause });

  const adminContext = pause ? null : data?.adminContext;
  const currentYear = new Date().getFullYear();
  const { minYear, maxYear } = useMemo(
    () => getBusinessYearRange(adminContext, currentYear),
    [adminContext, currentYear],
  );

  return { minYear, maxYear, fetching: !pause && fetching };
}
