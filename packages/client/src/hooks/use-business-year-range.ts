import { useContext, useMemo } from 'react';
import { useQuery } from 'urql';
import { BusinessYearRangeDocument, type BusinessYearRangeQuery } from '../gql/graphql.js';
import { getMembershipRole } from '../helpers/memberships.js';
import { UserContext } from '../providers/user-provider.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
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
  const scope = userContext?.context.activeReadScope ?? [];
  const role = getMembershipRole(userContext?.context, scope[0]);
  const pause = scope.length !== 1 || !role || !ADMIN_CONTEXT_ROLES.has(role);

  const [{ data, fetching }] = useQuery({ query: BusinessYearRangeDocument, pause });

  const adminContext = pause ? null : data?.adminContext;
  const currentYear = new Date().getFullYear();
  const { minYear, maxYear } = useMemo(
    () => getBusinessYearRange(adminContext, currentYear),
    [adminContext, currentYear],
  );

  return { minYear, maxYear, fetching: !pause && fetching };
}
