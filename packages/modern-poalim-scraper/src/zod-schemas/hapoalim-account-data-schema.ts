import { z } from 'zod';
import { issueLines, summariseLines, type TwoTierResult } from './two-tier.js';

const BankNumberSchema = z.literal(12);
const ExtendedBankNumberSchema = z.literal(912);

const BranchNumberSchema = z.number().int().min(100).max(999);

const AccountNumberSchema = z.number().int().min(10_000).max(999_999);

const PartyPreferredIndicationSchema = z.literal(0);

const PartyAccountInvolvementCodeSchema = z.union([z.literal(1), z.literal(201), z.literal(603)]);

const AccountDealDateSchema = z.literal(0);

const AccountUpdateDateSchema = z.union([
  z.number().int().min(10_000_000).max(99_999_999),
  z.literal(0),
]);

const MetegDoarNetSchema = z.union([z.literal(0), z.literal(1)]);

const KodHarshaatPeilutSchema = z.union([z.literal(1), z.literal(3)]);

const AccountClosingReasonCodeSchema = z.union([z.literal(0), z.literal(1)]);

const ProductLabelSchema = z.string();

const AccountAgreementOpeningDateSchema = z.literal(0);

const ServiceAuthorizationDescSchema = z.union([z.literal('לא חתום'), z.literal('פעולות ומידע')]);

const BranchTypeCodeSchema = z.union([z.literal(0), z.literal(2)]);

const MymailEntitlementSwitchSchema = z.union([z.literal(0), z.literal(1)]);

export const AccountDataItemSchema = z
  .object({
    accountAgreementOpeningDate: AccountAgreementOpeningDateSchema,
    accountClosingReasonCode: AccountClosingReasonCodeSchema,
    accountDealDate: AccountDealDateSchema,
    accountName: z.string().optional(),
    accountNumber: AccountNumberSchema,
    accountUpdateDate: AccountUpdateDateSchema,
    bankNumber: BankNumberSchema,
    branchNumber: BranchNumberSchema,
    branchTypeCode: BranchTypeCodeSchema,
    extendedBankNumber: ExtendedBankNumberSchema,
    kodHarshaatPeilut: KodHarshaatPeilutSchema,
    metegDoarNet: MetegDoarNetSchema,
    mymailEntitlementSwitch: MymailEntitlementSwitchSchema,
    partyAccountInvolvementCode: PartyAccountInvolvementCodeSchema,
    partyPreferredIndication: PartyPreferredIndicationSchema,
    productLabel: ProductLabelSchema,
    serviceAuthorizationDesc: ServiceAuthorizationDescSchema,
    defaultSwitch: z.boolean().optional(),
    isClosed: z.boolean(),
    isPinned: z.boolean(),
  })
  .strict();

/**
 * The `general/accounts` response: the strict schema (see `two-tier.ts`), every field the bank
 * sends with its exact type.
 */
export const HapoalimAccountDataStrictSchema = z.array(AccountDataItemSchema).min(1);

/**
 * The fields of an account that callers use (they address every later call), checked; everything
 * else is passed through as sent. An empty list is still an error: there is nothing to scrape.
 */
const AccountDataItemCoreSchema = z.looseObject({
  bankNumber: z.number().int(),
  branchNumber: z.number().int(),
  accountNumber: z.number().int(),
});

/** The core schema of the `general/accounts` response (see `two-tier.ts`). */
export const HapoalimAccountDataCoreSchema = z.array(AccountDataItemCoreSchema).min(1);

/** The account list as `getAccountsData` returns it: core fields typed, the rest as sent. */
export type HapoalimAccountData = z.infer<typeof HapoalimAccountDataCoreSchema>;

/** `validateAccountList`'s result: a two-tier result, and the rows it had to leave out. */
export type AccountListResult = TwoTierResult<HapoalimAccountData> & {
  /** The indexes, in the bank's list, of the accounts that could not be read and were left out. */
  unreadableRows?: number[];
};

/**
 * Validates the `general/accounts` response in two tiers, one account at a time: every account
 * addresses its own calls, so an account the core cannot read is left out (its index is in
 * `unreadableRows`) and the others are still usable. The data is null only when no account is
 * usable, or the response is not a list.
 */
export function validateAccountList(raw: unknown): AccountListResult {
  const strict = HapoalimAccountDataStrictSchema.safeParse(raw);
  const strictLines = strict.success ? [] : issueLines(strict.error.issues, [], raw);
  const result = (data: HapoalimAccountData | null, coreLines: string[], valid: boolean) => {
    const lines = [...strictLines, ...coreLines.filter(line => !strictLines.includes(line))];
    return {
      data,
      isValid: strict.success && valid,
      errors: lines.length > 0 ? summariseLines(lines) : null,
    };
  };

  if (!Array.isArray(raw)) {
    const core = HapoalimAccountDataCoreSchema.safeParse(raw);
    return result(null, core.success ? [] : issueLines(core.error.issues, [], raw), false);
  }
  const accounts: HapoalimAccountData = [];
  const unreadableRows: number[] = [];
  const coreLines: string[] = [];
  for (const [index, row] of raw.entries()) {
    const account = AccountDataItemCoreSchema.safeParse(row);
    if (account.success) {
      accounts.push(account.data);
    } else {
      unreadableRows.push(index);
      coreLines.push(...issueLines(account.error.issues, [index], row));
    }
  }
  if (accounts.length === 0) {
    return result(null, raw.length === 0 ? ['the bank returned no accounts'] : coreLines, false);
  }
  return {
    ...result(accounts, coreLines, unreadableRows.length === 0),
    ...(unreadableRows.length > 0 ? { unreadableRows } : {}),
  };
}
/** The account list when it passed the strict schema (`isValid: true`). */
export type HapoalimAccountDataStrict = z.infer<typeof HapoalimAccountDataStrictSchema>;
