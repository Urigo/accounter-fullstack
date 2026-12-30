import type { ReactNode } from 'react';
import type { LoaderFunctionArgs, Params } from 'react-router';

/**
 * Type-safe route parameter definitions
 */

export interface ChargeParams extends Params {
  chargeId: string;
}

export interface BusinessParams extends Params {
  businessId: string;
}

export interface TaxCategoryParams extends Params {
  taxCategoryId: string;
}

export interface BusinessTripParams extends Params {
  businessTripId: string;
}

export interface ReportYearParams extends Params {
  year?: string;
}

/**
 * Type-safe loader argument types
 */
export type ChargeLoaderArgs = LoaderFunctionArgs<ChargeParams>;
export type BusinessLoaderArgs = LoaderFunctionArgs<BusinessParams>;
export type BusinessTripLoaderArgs = LoaderFunctionArgs<BusinessTripParams>;
export type ReportYearLoaderArgs = LoaderFunctionArgs<ReportYearParams>;

/**
 * Helper functions to validate and parse params
 */
export function validateChargeParams(params: Params): ChargeParams {
  if (!params.chargeId) {
    throw new Response('Charge ID is required', { status: 400 });
  }
  return { chargeId: params.chargeId };
}

export function validateBusinessParams(params: Params): BusinessParams {
  if (!params.businessId) {
    throw new Response('Business ID is required', { status: 400 });
  }
  return { businessId: params.businessId };
}

export function validateTaxCategoryParams(params: Params): TaxCategoryParams {
  if (!params.taxCategoryId) {
    throw new Response('Tax category ID is required', { status: 400 });
  }
  return { taxCategoryId: params.taxCategoryId };
}

export function validateBusinessTripParams(params: Params): BusinessTripParams {
  if (!params.businessTripId) {
    throw new Response('Business Trip ID is required', { status: 400 });
  }
  return { businessTripId: params.businessTripId };
}

export function parseYearParam(params: Params): number | undefined {
  if (!params.year) return undefined;
  const year = parseInt(params.year, 10);
  if (Number.isNaN(year) || year < 2000 || year > 2100) {
    throw new Response('Invalid year parameter', { status: 400 });
  }
  return year;
}

/** What a breadcrumb function gets besides the route's params */
export interface BreadcrumbContext {
  /** The route's loader data. Undefined when the loader threw: the failed match is still listed. */
  data: unknown;
  /** The search params of the current location, e.g. a detail page's `?tab=` */
  searchParams: URLSearchParams;
}

export interface BreadcrumbItem {
  title: ReactNode;
  /** Where the crumb leads, unless it is the last one. The route's own path when left out. */
  path?: string;
}

export interface RouteHandle {
  /** A function may return several crumbs, for a level of the path that has no route of its own. */
  breadcrumb?: string | ((params: Params, context: BreadcrumbContext) => string | BreadcrumbItem[]);
  title?: string | ((data?: unknown) => string);
  /** The screen sets `document.title` itself: `DocumentTitle` leaves it alone. */
  ownsDocumentTitle?: boolean;
  [key: string]: unknown;
}
