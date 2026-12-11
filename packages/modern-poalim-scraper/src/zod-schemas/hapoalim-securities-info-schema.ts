import { z } from 'zod';
import { issueLines, summariseLines, type TwoTierResult } from './two-tier.js';
import { toXmlList, xmlJsonList } from './xml-json-list.js';

/**
 * Static reference info for a single security, from the "mytrade" portfolio API
 * (`View.Meta.Security[]`). Keys prefixed with `-` are XML-to-JSON artifacts.
 *
 * Every key is always present; absent values arrive as `null` rather than being
 * omitted. `expirationDate`, `creationEquityNum` and `contractType` were null in
 * every observed row, so they are typed permissively rather than as `z.null()`.
 */
const PoalimSecurityInfoFields = {
  '-Key': z.string(),
  EngName: z.string(),
  HebName: z.string(),
  ItemType: z.string(),
  IsEtf: z.boolean().nullable(),
  IsForeign: z.boolean(),
  CurrencyCode: z.string(),
  Exchange: z.string(),
  EquityType: z.number(),
  AllowedOrderDirection: z.string().nullable(),
  EquitySubType: z.number(),
  EngSymbol: z.string().nullable(),
  HebSymbol: z.string().nullable(),
  Symbol: z.string().nullable(),
  ExpirationDate: z.string().nullable(),
  StockType: z.string().nullable(),
  CreationEquityNum: z.string().nullable(),
  ContractType: z.string().nullable(),
};

/** A security of `View.Meta`, strict: these fields and no other. */
const PoalimSecurityInfoSchema = z.strictObject(PoalimSecurityInfoFields);

/**
 * A security of `View.Meta`, core: the same fields with the same types (they are all uploaded),
 * and any other field passed through, so a field the bank adds is reported but loses nothing.
 */
const PoalimSecurityInfoCoreSchema = z.looseObject(PoalimSecurityInfoFields);

/**
 * One holding of the account, from `View.Account.AccountPosition.Balance[]`: the strict schema
 * (see `two-tier.ts`), every field the bank sends with its exact type. The types of `ProfitLoss`,
 * `LienNv`, `LoanNv`, `Key`, `ExpiryDate`, `ValueDate`, `Product` and `Group`, and of the fields
 * from `BaseRateChangePercentage` on (added by the bank in December 2026) apart from `Rating` and
 * `RatingVL` (numbers, observed), are inferred, not observed; a wrong guess shows up as an issue,
 * never as lost data.
 */
const PoalimAccountBalanceStrictSchema = z.strictObject({
  /** The security's key, the same as `Meta.Security[]['-Key']`. */
  EquityNumber: z.string(),
  BaseRate: z.number(),
  LastRate: z.number(),
  MorningNV: z.number(),
  MorningVL: z.number(),
  /** Units held. Can be fractional. */
  OnlineNV: z.number(),
  /** Value in the security's currency: units × `LastRate` ÷ the currency divider. */
  OnlineVL: z.number(),
  /** Value in shekels. */
  OnlineNisVL: z.number(),
  AvailableNV: z.number(),
  AveragePrice: z.number(),
  MorningAveragePrice: z.number(),
  AveragePriceVL: z.number(),
  IsAdjustedAvgPrice: z.boolean(),
  CurrencyCode: z.string(),
  /** `TA` for Tel Aviv, `FN` for foreign. */
  Source: z.enum(['TA', 'FN']),
  SubAccount: z.string(),
  DelayInMin: z.number(),
  ProfitLoss: z.number(),
  LienNv: z.number(),
  LoanNv: z.number(),
  Key: z.null(),
  ExpiryDate: z.string().nullable(),
  ValueDate: z.string().nullable(),
  Product: z.string().nullable(),
  Group: z.string().nullable(),
  /** Change of `LastRate` against `BaseRate`, in percent. */
  BaseRateChangePercentage: z.number().nullable(),
  /** Observed as a number; its meaning is not known yet. */
  Rating: z.number().nullable(),
  /** Observed as a number. */
  RatingVL: z.number().nullable(),
  SubAccountName: z.string().nullable(),
  /** Profit or loss against the average cost, in the security's currency. */
  AveragePriceProfitLoss: z.number().nullable(),
  /** The same, in shekels. */
  AveragePriceProfitLossNis: z.number().nullable(),
  /** The same, in percent of the cost. */
  AveragePriceProfitLossPercentage: z.number().nullable(),
  /** The holding's share of the account's value, in percent. */
  OnlinePercentage: z.number().nullable(),
});

/**
 * The fields of a holding that callers use, checked; everything else is passed through as sent.
 * The amounts may be missing or null: a holding that lacks one is still worth reporting.
 */
const PoalimAccountBalanceCoreSchema = z.looseObject({
  EquityNumber: z.string(),
  OnlineNV: z.number().nullish(),
  OnlineVL: z.number().nullish(),
  OnlineNisVL: z.number().nullish(),
  CurrencyCode: z.string().nullish(),
});

/** `''` (an empty XML element) as `null`. */
const emptyAsNull = (value: unknown) => (value === '' ? null : value);

/** `null`, `''` (an empty XML element) or `[]`: the bank saying "none" in so many words. */
const isExplicitlyEmpty = (value: unknown) =>
  value === null || value === '' || (Array.isArray(value) && value.length === 0);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The issue for a key the holdings cannot be read without. */
const missingKey = (key: string) =>
  `missing: without ${key} the holdings cannot be told from an empty account (null, '' or [] would mean none)`;

/**
 * A position's `Balance`, the rows. The key must be there: `null`, `''` or `[]` mean no rows, but
 * a missing key (renamed, say) would otherwise read as an account that sold everything. A lone
 * row is wrapped.
 */
function balanceSchema<T extends z.ZodType>(balance: T) {
  return z.preprocess((value, ctx) => {
    if (value === undefined) {
      ctx.addIssue({ code: 'custom', message: missingKey('Balance') });
      return z.NEVER;
    }
    return toXmlList(value);
  }, z.array(balance));
}

/**
 * `AccountPosition`, as one position with its `Balance` rows. The key must be there, for the
 * reason `balanceSchema` gives; `null`, `''` or `[]` mean no positions.
 *
 * An array of positions has their rows put together in one `Balance` list, in both tiers (only
 * the rows are used), and the positions' other fields are dropped. Issue paths below it then index
 * into that merged list (`AccountPosition.Balance[4]` is the fifth row of all the positions), not
 * into a position. In the array a `null` or `''` position has no rows, and every other position
 * must be an object with its `Balance` key: one that is not makes the whole `AccountPosition`
 * unreadable, never a shorter list.
 */
function accountPositionSchema<T extends z.ZodType>(balance: T) {
  return z.preprocess(
    (value, ctx) => {
      if (value === undefined) {
        ctx.addIssue({ code: 'custom', message: missingKey('AccountPosition') });
        return z.NEVER;
      }
      if (isExplicitlyEmpty(value)) return { Balance: [] };
      if (!Array.isArray(value)) return value;
      const rows: unknown[] = [];
      let readable = true;
      for (const [index, position] of value.entries()) {
        if (position === null || position === '') continue;
        if (!isRecord(position)) {
          ctx.addIssue({
            code: 'custom',
            path: [index],
            message: `Invalid input: expected a position object, received ${typeof position}`,
          });
          readable = false;
        } else if (position['Balance'] === undefined) {
          ctx.addIssue({
            code: 'custom',
            path: [index, 'Balance'],
            message: missingKey('Balance'),
          });
          readable = false;
        } else {
          rows.push(...toXmlList(position['Balance']));
        }
      }
      return readable ? { Balance: rows } : z.NEVER;
    },
    z.looseObject({ Balance: balanceSchema(balance) }),
  );
}

/**
 * `Account` and `AccountPosition` stay loose at their own level, the one exception to the strict
 * schemas: their own fields (the account totals, and whatever a position carries besides
 * `Balance`) are not modelled yet. Model them strictly once a capture lists them. The keys that
 * lead to the rows are required all the same (see `accountPositionSchema`).
 */
const accountObject = <T extends z.ZodType>(balance: T) =>
  z.looseObject({ AccountPosition: accountPositionSchema(balance) });

/**
 * `View.Account`, strict: required, `null` or `''` allowed, else an account object whose holdings
 * can be read. A missing key is reported (every API change is), but the core leaves it absent,
 * which costs nothing but the holdings. Whether the bank omits it for an account with no
 * securities is not known yet; if the first live runs show it does, relax this to optional.
 */
const AccountStrictSchema = z.preprocess((value, ctx) => {
  if (value === undefined) {
    ctx.addIssue({ code: 'custom', message: 'missing: holdings not read for this account' });
    return z.NEVER;
  }
  return emptyAsNull(value);
}, accountObject(PoalimAccountBalanceStrictSchema).nullable());

/** The holdings of an empty portfolio, as the core gives them. */
const NO_HOLDINGS = { AccountPosition: { Balance: [] } };

/**
 * `View.Account`, core. The bank's own `null` or `''` is its way of saying the account holds
 * nothing, so it becomes an empty list of holdings here; that leaves `null`, set by
 * `validateSecuritiesInfo`, to mean only "the holdings could not be read".
 */
const AccountCoreSchema = z.preprocess(
  value => (value === null || value === '' ? NO_HOLDINGS : value),
  accountObject(PoalimAccountBalanceCoreSchema).optional(),
);

/**
 * `View.Meta`, static reference info per security. Its `Security` list is omitted entirely for
 * accounts with no securities portfolio: that is an empty portfolio, not a malformed response, so
 * it becomes []. A lone security is wrapped, as everywhere else.
 */
const MetaStrictSchema = z.strictObject({
  '-AsOfDate': z.string(),
  Security: xmlJsonList(PoalimSecurityInfoSchema),
});

/** `View.Meta`, core: the same fields, any other passed through (see `PoalimSecurityInfoCoreSchema`). */
const MetaCoreSchema = z.looseObject({
  '-AsOfDate': z.string(),
  Security: xmlJsonList(PoalimSecurityInfoCoreSchema),
});

/**
 * The `account/view` response: the strict schema (see `two-tier.ts`). Strict at the top, in
 * `View`, `View.Meta` and the holding rows; `View.Orders` is listed but not modelled, and
 * `Account` and `AccountPosition` are loose at their own level (see `accountObject`).
 */
export const HapoalimSecuritiesInfoStrictSchema = z.strictObject({
  View: z.strictObject({
    Meta: MetaStrictSchema,
    Account: AccountStrictSchema,
    // Open orders: not used, not modelled.
    Orders: z.unknown().optional(),
  }),
});

/**
 * The core of the response apart from `View.Account`, which is parsed on its own (see
 * `validateSecuritiesInfo`).
 */
const SecuritiesInfoBaseCoreSchema = z.looseObject({
  View: z.looseObject({ Meta: MetaCoreSchema, Account: z.unknown().optional() }),
});

/**
 * Validates an `account/view` response in two tiers, with `View.Account` as a unit of its own
 * inside the core:
 *
 * - `View.Meta` (or the response's frame) failing its core makes the whole response unusable:
 *   `data: null`. Its core is loose, so only a used field that is missing or of another type, or a
 *   `Security` that is not a list of objects, does that; a field the bank adds is only reported.
 * - `View.Account` failing its core (a holding whose key or amounts changed type, a renamed
 *   `AccountPosition` or `Balance` key, say) leaves `View.Meta` usable: `data` keeps it, with
 *   `View.Account: null`, and `errors` says why. The rows are never dropped one by one: the
 *   holdings are a snapshot of the whole account, so a partial list would read as sold holdings.
 *
 * `isValid` is false whenever the strict schema or any core part failed, and `errors` lists every
 * issue, readable and summarised (see `two-tier.ts`).
 */
export function validateSecuritiesInfo(raw: unknown): TwoTierResult<HapoalimSecuritiesInfo> {
  const strict = HapoalimSecuritiesInfoStrictSchema.safeParse(raw);
  const lines = strict.success ? [] : issueLines(strict.error.issues);

  const base = SecuritiesInfoBaseCoreSchema.safeParse(raw);
  if (!base.success) {
    return {
      data: null,
      isValid: false,
      errors: summariseLines([...lines, ...issueLines(base.error.issues)]),
    };
  }

  const { View: view } = base.data;
  const account = AccountCoreSchema.safeParse(view.Account);
  if (!account.success) {
    lines.unshift(
      'View.Account: the holdings could not be read, so View.Account is null and this response carries no holdings.',
      ...issueLines(account.error.issues, ['View', 'Account']),
    );
  }
  const data = {
    ...base.data,
    View: {
      ...view,
      ...('Account' in view ? { Account: account.success ? account.data : null } : {}),
    },
  } as HapoalimSecuritiesInfo;

  return {
    data,
    isValid: strict.success && account.success,
    errors: lines.length > 0 ? summariseLines(lines) : null,
  };
}

/** The holdings, as the core reads them. */
export type HapoalimSecuritiesAccount = NonNullable<z.output<typeof AccountCoreSchema>>;

/**
 * The response as `getSecuritiesInfo` returns it with `validateSchema: true`: core fields typed,
 * the rest as sent. Without validation it is the raw body under this type, and none of the below
 * holds. With it, `View.Account` tells three cases apart:
 *
 * - an object: the holdings, read in full. `AccountPosition.Balance` is `[]` when the account
 *   holds nothing, which is also what the bank's own `Account: null` or `''` becomes;
 * - `null`: the holdings could not be read (see `errors`). Take no snapshot: this says nothing
 *   about what the account holds;
 * - absent: the response had no `View.Account`. Treat it like `null`. It is reported in `errors`
 *   (`View.Account: missing: …`) with `isValid: false`, unless the first live runs show the bank
 *   omits it for an account with no securities, in which case that report will be dropped.
 */
export type HapoalimSecuritiesInfo = z.infer<typeof SecuritiesInfoBaseCoreSchema> & {
  View: { Account?: HapoalimSecuritiesAccount | null };
};
/** The response when it passed the strict schema (`isValid: true`). */
export type HapoalimSecuritiesInfoStrict = z.infer<typeof HapoalimSecuritiesInfoStrictSchema>;
export type PoalimSecurityInfo = z.infer<typeof PoalimSecurityInfoSchema>;
export type PoalimAccountBalance = z.infer<typeof PoalimAccountBalanceCoreSchema>;
export type PoalimAccountBalanceStrict = z.infer<typeof PoalimAccountBalanceStrictSchema>;
