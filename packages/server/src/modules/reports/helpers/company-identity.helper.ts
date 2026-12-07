import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminBusinessesProvider } from '../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import type {
  IGetAdminBusinessesByIdsResult,
  IGetBusinessesByIdsResult,
} from '../../financial-entities/types.js';
import { mapReport1214ProfileRow } from '../../report-1214/helpers/report-1214-profile.helper.js';
import { Report1214ProfileProvider } from '../../report-1214/providers/report-1214-profile.provider.js';
import type { Report1214CompanyOverridesData } from '../../report-1214/types.js';

/**
 * The company identity of the annual forms (1214, 1342, 901א, and form 973 next): who the company
 * is, in one place, so the forms cannot drift apart. Where each fact lives:
 *
 * - name, file number (`vat_number`), address, phone, email: the business (`businesses`);
 * - assessing office, incorporation date (`registration_date`), tax representative: the admin
 *   business (`businesses_admin`);
 * - the year's 1214 profile overrides the registered name, the business address, the email and the
 *   occupation description (the company details the company files with the tax authority).
 *
 * The fields are raw and form-neutral. Each form keeps what is its own: phone parsing, required
 * fields and the issues about them, and formatting.
 *
 * TODO(form 973): the 6111 header (`shaam6111.helper.ts`) maps the file number on its own and is
 * not moved here yet.
 */

/** The business columns the identity is taken from. */
export type CompanyIdentityBusiness = Pick<
  IGetBusinessesByIdsResult,
  | 'name'
  | 'hebrew_name'
  | 'vat_number'
  | 'address'
  | 'address_hebrew'
  | 'city'
  | 'zip_code'
  | 'email'
  | 'phone_number'
>;

/** The admin-business columns the identity is taken from (all optional: not every business is one). */
export type CompanyIdentityAdminBusiness = Partial<
  Pick<
    IGetAdminBusinessesByIdsResult,
    | 'name'
    | 'vat_number'
    | 'registration_date'
    | 'tax_assessing_office'
    | 'tax_representative_name'
    | 'tax_representative_license'
  >
>;

/** The members of the year's 1214 profile (`company`) that override the identity. */
export type CompanyIdentityProfile = Partial<
  Pick<
    Report1214CompanyOverridesData,
    'registeredName' | 'businessAddress' | 'email' | 'occupationDescription'
  >
>;

export interface CompanyIdentity {
  /**
   * The name the forms print: the 1214 profile's registered name, else the Hebrew name, else the
   * name (trimmed). `undefined` when none is set.
   */
  companyName?: string;
  /** `businesses.name`, as stored. */
  name?: string;
  /** `businesses_admin.name`, as stored. */
  adminName?: string;
  /** `businesses.hebrew_name` (trimmed). */
  hebrewName?: string;
  /** The file number: `businesses.vat_number` (trimmed). */
  fileNumber?: string;
  /** `businesses_admin.vat_number`, as stored (form 1342 prefers it to the business's). */
  adminFileNumber?: string | null;
  /** The address of the books: the Hebrew address, else the address, with the city and zip code. */
  booksAddress?: string;
  /** The 1214 profile's business address (trimmed): replaces `booksAddress` where a form says so. */
  businessAddressOverride?: string;
  /** `businesses.phone_number` (trimmed), unparsed. */
  phone?: string;
  /** The 1214 profile's email, else `businesses.email` (trimmed). */
  email?: string;
  /** The 1214 profile's occupation description (trimmed). */
  occupationDescription?: string;
  /** The tax assessing office (`businesses_admin.tax_assessing_office`, trimmed). */
  assessingOffice?: string;
  /** The incorporation date: `businesses_admin.registration_date`. */
  incorporationDate?: TimelessDateString;
  /** `businesses_admin.tax_representative_name`, as stored. */
  taxRepresentativeName?: string | null;
  /** `businesses_admin.tax_representative_license`, as stored. */
  taxRepresentativeLicense?: string | null;
}

/** `"<street>, <city> <zip>"`, leaving out the empty parts; `undefined` when nothing is set. */
export function composeAddress(
  street: string | null | undefined,
  city: string | null | undefined,
  zipCode: string | null | undefined,
): string | undefined {
  const locality = [city, zipCode]
    .map(part => part?.trim())
    .filter(Boolean)
    .join(' ');
  const address = [street?.trim(), locality].filter(Boolean).join(', ');
  return address || undefined;
}

/** Trimmed text, or `undefined` when empty. */
function text(value: string | null | undefined): string | undefined {
  return value?.trim() || undefined;
}

/**
 * Pure part of {@link loadCompanyIdentity}: the identity from the rows. Never invents data: a fact
 * that is not set is `undefined`, and each form decides what that means (an issue, a blank).
 */
export function resolveCompanyIdentity({
  business,
  adminBusiness,
  profile1214,
}: {
  business: CompanyIdentityBusiness | null | undefined;
  adminBusiness: CompanyIdentityAdminBusiness | null | undefined;
  /** The year's 1214 profile `company` block; absent: the books alone. */
  profile1214?: CompanyIdentityProfile | null;
}): CompanyIdentity {
  const hebrewName = text(business?.hebrew_name);
  return {
    companyName: text(profile1214?.registeredName) ?? hebrewName ?? text(business?.name),
    name: business?.name,
    adminName: adminBusiness?.name,
    hebrewName,
    fileNumber: text(business?.vat_number),
    adminFileNumber: adminBusiness?.vat_number,
    booksAddress: business
      ? composeAddress(
          text(business.address_hebrew) ?? text(business.address),
          business.city,
          business.zip_code,
        )
      : undefined,
    businessAddressOverride: text(profile1214?.businessAddress),
    phone: text(business?.phone_number),
    email: text(profile1214?.email) ?? text(business?.email),
    occupationDescription: text(profile1214?.occupationDescription),
    assessingOffice: text(adminBusiness?.tax_assessing_office),
    incorporationDate: adminBusiness?.registration_date ?? undefined,
    taxRepresentativeName: adminBusiness?.tax_representative_name,
    taxRepresentativeLicense: adminBusiness?.tax_representative_license,
  };
}

export interface LoadCompanyIdentityOptions {
  /** Throw `Business ID="…" not found` when `ownerId` is not a business. */
  requireBusiness?: boolean;
}

/**
 * Loads the company identity of an owner (the business, its admin business and, for a `year`, the
 * year's 1214 profile) and resolves it ({@link resolveCompanyIdentity}).
 *
 * Pass `year: null` for the books alone, without the 1214 profile's overrides (form 1342 does not
 * apply them today). Pass the operation's `context.injector`: the providers it reads are
 * operation-scoped.
 */
export async function loadCompanyIdentity(
  injector: Injector,
  ownerId: string,
  year: number | null,
  { requireBusiness = false }: LoadCompanyIdentityOptions = {},
): Promise<CompanyIdentity> {
  const [business, adminBusiness, profileRow] = await Promise.all([
    injector.get(BusinessesProvider).getBusinessByIdLoader.load(ownerId),
    injector.get(AdminBusinessesProvider).getAdminBusinessByIdLoader.load(ownerId),
    year === null
      ? null
      : injector
          .get(Report1214ProfileProvider)
          .getProfileByOwnerAndYearLoader.load({ ownerId, year }),
  ]);
  if (requireBusiness && !business) {
    throw new GraphQLError(`Business ID="${ownerId}" not found`);
  }
  return resolveCompanyIdentity({
    business,
    adminBusiness,
    profile1214: year === null ? null : mapReport1214ProfileRow(profileRow, ownerId, year).company,
  });
}
