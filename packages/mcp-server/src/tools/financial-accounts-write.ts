import { z } from 'zod';
import { ToolInputError } from '../errors/taxonomy.js';
import type {
  McpCreateFinancialAccountMutation,
  McpFinancialAccountsForCreateQuery,
} from '../gql/index.js';
import { CURRENCIES } from './documents-edit-write.js';
import { shapeWriteResult, writeResultDescription } from './output.js';
import type {
  ToolDefinition,
  ToolExecutionContext,
  ToolObservation,
  ToolResult,
} from './registry.js';
import { WRITE_SCOPE_DESCRIPTION_SUFFIX, writeTargetBusinessIdInput } from './scope-input.js';

/**
 * Write tool: create a financial account — a bank account, credit card, crypto wallet, deposit
 * or securities account whose transactions Accounter ingests.
 *
 * An account is what the scrapers' rows attach to: the ingestion triggers look the account up by
 * its number (and type), so a new bank or payment platform cannot be ingested until its account
 * exists. The input mirrors upstream `CreateFinancialAccountInput` as the UI's "Add financial
 * account" dialog fills it: number, name, type, private or business, the bank details and a tax
 * category per currency. `ownerId` is not an input: it is the write target.
 *
 * Facts read off `createFinancialAccount` that shape it:
 *
 * - A `BANK_ACCOUNT` without a bank number and a branch number is refused before anything is
 *   stored (a bank account is read together with its bank details). The tool refuses it first.
 * - Bank details are stored only when at least one of them is set; the tax categories only when
 *   `currencies` is non-empty.
 * - It is not transactional: the account, then its bank details, then its tax categories are
 *   inserted one after the other, and a failure part-way leaves the earlier rows behind.
 * - `settlementAccountId` (the bank account a card is debited from) is accepted only for a
 *   `CREDIT_CARD`, and must be a `BANK_ACCOUNT` of the same owner; otherwise the upstream refuses
 *   the whole create. The tool refuses it on a non-card type first.
 * - Nothing upstream stops two accounts sharing a number, and the ingestion triggers would then
 *   find either. The tool reads the owner's accounts first and refuses a number it already has
 *   for the same type, so a retry after an error cannot create a second one.
 */

export const CREATE_FINANCIAL_ACCOUNT_TOOL_NAME = 'accounter_create_financial_account';

/** Mirrors the upstream `FinancialAccountType` enum. */
export const FINANCIAL_ACCOUNT_TYPES = [
  'BANK_ACCOUNT',
  'CREDIT_CARD',
  'CRYPTO_WALLET',
  'BANK_DEPOSIT_ACCOUNT',
  'FOREIGN_SECURITIES',
] as const;

/** Mirrors the upstream `PrivateOrBusinessType` enum. */
export const PRIVATE_OR_BUSINESS_TYPES = ['PRIVATE', 'BUSINESS'] as const;

const optionalInt = z.number().int().optional();

/** Mirrors upstream `BankAccountInsertInput`; the codes are the bank's own (Poalim) fields. */
const bankAccountDetailsInput = z
  .object({
    bankNumber: z.number().int().describe('The bank’s number (12 for Poalim, 11 for Discount, …).'),
    branchNumber: z.number().int().describe('The branch number.'),
    iban: z.string().min(1).max(50).optional(),
    swiftCode: z.string().min(1).max(20).optional(),
    extendedBankNumber: optionalInt,
    partyPreferredIndication: optionalInt,
    partyAccountInvolvementCode: optionalInt,
    accountDealDate: optionalInt,
    accountUpdateDate: optionalInt,
    metegDoarNet: optionalInt,
    kodHarshaatPeilut: optionalInt,
    accountClosingReasonCode: optionalInt,
    accountAgreementOpeningDate: optionalInt,
    serviceAuthorizationDesc: z.string().min(1).max(200).optional(),
    branchTypeCode: optionalInt,
    mymailEntitlementSwitch: optionalInt,
    productLabel: z.string().min(1).max(200).optional(),
  })
  .optional()
  .describe(
    'Bank details. Required for a BANK_ACCOUNT, which needs at least `bankNumber` and ' +
      '`branchNumber`; an account held outside an Israeli bank (a payment platform) uses 0 for ' +
      'both. The remaining fields are the bank’s own account codes, as the UI dialog shows them.',
  );

const createFinancialAccountInput = z.object({
  memberBusinessId: writeTargetBusinessIdInput,
  number: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .describe(
      'The account number exactly as the bank or scraper reports it — the ingestion matches rows ' +
        'to the account by it (for a card, its last four digits; for a payment platform, the ' +
        'account holder ID).',
    ),
  name: z.string().trim().min(1).max(200).describe('A display name, e.g. "Poalim USD".'),
  type: z.enum(FINANCIAL_ACCOUNT_TYPES).describe('The kind of account.'),
  privateOrBusiness: z
    .enum(PRIVATE_OR_BUSINESS_TYPES)
    .describe('Whether the account is the business’s own (BUSINESS) or a private one (PRIVATE).'),
  bankAccountDetails: bankAccountDetailsInput,
  currencies: z
    .array(
      z.object({
        currency: z.enum(CURRENCIES),
        taxCategoryId: z
          .string()
          .min(1)
          .describe(
            'The tax category the account’s balance in this currency is booked to (resolve with ' +
              'accounter_list_tax_categories, or create it with accounter_create_tax_category).',
          ),
      }),
    )
    .max(CURRENCIES.length)
    .optional()
    .describe(
      'One entry per currency the account holds, each with its tax category. The ledger needs ' +
        'it to book the account’s transactions in that currency.',
    ),
  settlementAccountId: z
    .string()
    .min(1)
    .optional()
    .describe(
      'CREDIT_CARD only: the id of the business’s BANK_ACCOUNT the card is debited from (resolve ' +
        'with accounter_list_financial_accounts). It helps link the bank’s card debits to the ' +
        'card’s statements. Omit it when unknown.',
    ),
});
type CreateFinancialAccountInput = z.infer<typeof createFinancialAccountInput>;

const FINANCIAL_ACCOUNTS_FOR_CREATE_QUERY = /* GraphQL */ `
  query McpFinancialAccountsForCreate($ownerId: UUID!) {
    financialAccountsByOwner(ownerId: $ownerId) {
      id
      name
      number
      type
    }
  }
`;

const CREATE_FINANCIAL_ACCOUNT_MUTATION = /* GraphQL */ `
  mutation McpCreateFinancialAccount($input: CreateFinancialAccountInput!) {
    createFinancialAccount(input: $input) {
      id
      name
      number
      type
      privateOrBusiness
      accountTaxCategories {
        currency
        taxCategory {
          id
          name
        }
      }
      ... on BankFinancialAccount {
        bankNumber
        branchNumber
        iban
        swiftCode
      }
    }
  }
`;

/** The upstream `bankAccountDetails` object: only what the caller passed. */
function bankDetailsOf(input: CreateFinancialAccountInput): Record<string, unknown> | undefined {
  if (!input.bankAccountDetails) return undefined;
  return Object.fromEntries(
    Object.entries(input.bankAccountDetails).filter(([, value]) => value !== undefined),
  );
}

async function createFinancialAccountHandler(
  input: CreateFinancialAccountInput,
  context: ToolExecutionContext,
): Promise<ToolResult> {
  if (input.type === 'BANK_ACCOUNT' && !input.bankAccountDetails) {
    throw new ToolInputError('A bank account needs a bank number and a branch number', [
      {
        path: 'bankAccountDetails',
        message: 'pass bankNumber and branchNumber (0 and 0 for an account outside a bank)',
      },
    ]);
  }
  if (input.settlementAccountId !== undefined && input.type !== 'CREDIT_CARD') {
    throw new ToolInputError('Only a credit card has a settlement account', [
      { path: 'settlementAccountId', message: 'omit it for a non-card account' },
    ]);
  }
  const currencies = input.currencies ?? [];
  if (new Set(currencies.map(entry => entry.currency)).size !== currencies.length) {
    throw new ToolInputError('A currency is listed twice', [
      { path: 'currencies', message: 'give each currency one tax category' },
    ]);
  }

  // The single-write-target policy rule guarantees exactly one id here.
  const ownerId = context.readScope.memberBusinessIds[0]!;
  const owned = await context.client.query<McpFinancialAccountsForCreateQuery>(
    { query: FINANCIAL_ACCOUNTS_FOR_CREATE_QUERY, variables: { ownerId } },
    context.upstream,
  );
  const existing = owned.financialAccountsByOwner.find(
    account => account.number === input.number && account.type === input.type,
  );
  if (existing) {
    throw new ToolInputError(`A ${input.type} account numbered "${input.number}" already exists`, [
      { path: 'number', message: `use the existing account ${existing.id} ("${existing.name}")` },
    ]);
  }

  const upstreamInput: Record<string, unknown> = {
    number: input.number,
    name: input.name,
    ownerId,
    type: input.type,
    privateOrBusiness: input.privateOrBusiness,
  };
  const bankAccountDetails = bankDetailsOf(input);
  if (bankAccountDetails) upstreamInput.bankAccountDetails = bankAccountDetails;
  if (currencies.length > 0) upstreamInput.currencies = currencies;
  if (input.settlementAccountId !== undefined) {
    upstreamInput.settlementAccountId = input.settlementAccountId;
  }

  const data = await context.client.mutate<McpCreateFinancialAccountMutation>(
    { query: CREATE_FINANCIAL_ACCOUNT_MUTATION, variables: { input: upstreamInput } },
    context.upstream,
  );

  const created = data.createFinancialAccount;
  const account = {
    id: created.id,
    name: created.name,
    number: created.number,
    type: created.type,
    privateOrBusiness: created.privateOrBusiness,
    ...('bankNumber' in created
      ? {
          bankNumber: created.bankNumber,
          branchNumber: created.branchNumber,
          iban: created.iban ?? null,
          swiftCode: created.swiftCode ?? null,
        }
      : {}),
    currencies: created.accountTaxCategories.map(entry => ({
      currency: entry.currency,
      taxCategory: { id: entry.taxCategory.id, name: entry.taxCategory.name },
    })),
  };

  return shapeWriteResult({
    action: 'create_financial_account',
    outcome: {
      financialAccountId: account.id,
      setFields: Object.keys(upstreamInput).filter(key => key !== 'ownerId'),
      scope: { memberBusinessIds: context.readScope.memberBusinessIds },
    },
    items: { key: 'financialAccounts', values: [account] },
    summary: `Created ${account.type} account "${account.name}" (${account.number}, ${account.id}).`,
  });
}

function observe(input: CreateFinancialAccountInput): ToolObservation {
  return {
    fields: {
      accountType: input.type,
      hasBankDetails: input.bankAccountDetails !== undefined,
      currencyCount: input.currencies?.length ?? 0,
      hasSettlementAccount: input.settlementAccountId !== undefined,
    },
  };
}

export const createFinancialAccountTool: ToolDefinition<typeof createFinancialAccountInput> = {
  name: CREATE_FINANCIAL_ACCOUNT_TOOL_NAME,
  description:
    'Create a financial account — a bank account, credit card, crypto wallet, deposit or ' +
    'securities account — so the transactions a scraper uploads for it can be ingested: ' +
    'ingestion attaches each row to the account with its `number`. Takes the fields the ' +
    'UI’s "Add financial account" dialog fills: `number`, `name`, `type` (BANK_ACCOUNT, ' +
    'CREDIT_CARD, CRYPTO_WALLET, BANK_DEPOSIT_ACCOUNT, FOREIGN_SECURITIES), ' +
    '`privateOrBusiness`, `bankAccountDetails` (required for a BANK_ACCOUNT: at least ' +
    '`bankNumber` and `branchNumber`, 0 and 0 for an account outside a bank) and `currencies` ' +
    '(one `{ currency, taxCategoryId }` per currency it holds; create missing categories with ' +
    '`accounter_create_tax_category` first), and, for a CREDIT_CARD only, an optional ' +
    '`settlementAccountId` (the business’s BANK_ACCOUNT it is debited from). The account is owned by the write target. A ' +
    'number the business already has for the same type is refused with the existing id, so a ' +
    'retry cannot create a duplicate. The upstream insert is not atomic (account, then bank ' +
    'details, then tax categories): if it reports an error, do not call again blindly — the ' +
    'account may exist without its details. The echo under `financialAccounts` is the new ' +
    'account with its `currencies` (and bank details for a bank account), its id also reported ' +
    'as `financialAccountId` alongside `setFields`. ' +
    writeResultDescription('financialAccounts') +
    ' ' +
    WRITE_SCOPE_DESCRIPTION_SUFFIX,
  inputSchema: createFinancialAccountInput,
  policy: {
    requiredRoles: ['business_owner', 'accountant'],
    requiresBusinessScope: true,
    dataClassification: 'business',
    mutating: true,
  },
  handler: createFinancialAccountHandler,
  observe,
};
