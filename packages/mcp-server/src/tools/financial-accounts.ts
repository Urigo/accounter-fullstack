import { z } from 'zod';
import type {
  McpListFinancialAccountsQuery,
  McpListFinancialAccountsQueryVariables,
} from '../gql/index.js';
import { FINANCIAL_ACCOUNT_TYPES } from './financial-accounts-write.js';
import { resultEnvelopeDescription, shapeListResult } from './output.js';
import type { ToolDefinition, ToolExecutionContext, ToolResult } from './registry.js';
import { memberBusinessIdsInput, SCOPE_DESCRIPTION_SUFFIX } from './scope-input.js';

/**
 * The financial accounts of the businesses you are a member of — what each
 * business's Accounts tab shows: bank accounts with their bank details, credit
 * cards, crypto wallets, deposit and securities accounts, each with the
 * currencies it holds and the tax category each currency is booked to.
 *
 * Account numbers and IBANs identify where money can be sent, so they are masked
 * unless the caller asks for them (`includeBankDetails: true`): every run of five
 * or more digits keeps only its last four, in the account's name as well, since a
 * bank account's default name is `<bank>-<account number>`. Bank and branch
 * numbers and the SWIFT code identify the bank, not the account, and are never
 * masked.
 *
 * Upstream has no owner on `FinancialAccount`, so the tool asks
 * `financialAccountsByOwner` once per business in scope and tags each account with
 * the business it asked for. A bank account stored without its bank details (bank
 * and branch number) cannot be read upstream, and fails that business's listing;
 * the app's Accounts tab fails on the same account.
 */

export const LIST_FINANCIAL_ACCOUNTS_TOOL_NAME = 'accounter_list_financial_accounts';

const listFinancialAccountsInput = z.object({
  memberBusinessIds: memberBusinessIdsInput,
  types: z
    .array(z.enum(FINANCIAL_ACCOUNT_TYPES))
    .min(1)
    .optional()
    .describe('Only accounts of these types. Omit for every type.'),
  includeBankDetails: z
    .boolean()
    .optional()
    .describe(
      'Return account numbers and IBANs in full. Off by default: they are masked to their last four digits. Turn it on only when the full number is needed, e.g. to fill in payment details.',
    ),
});
type ListFinancialAccountsInput = z.infer<typeof listFinancialAccountsInput>;

const LIST_FINANCIAL_ACCOUNTS_QUERY = /* GraphQL */ `
  query McpListFinancialAccounts($ownerId: UUID!) {
    financialAccountsByOwner(ownerId: $ownerId) {
      __typename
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
        accountNumber
        bankNumber
        branchNumber
        iban
        swiftCode
      }
      ... on CardFinancialAccount {
        fourDigits
      }
    }
  }
`;

type RawAccount = McpListFinancialAccountsQuery['financialAccountsByOwner'][number];

const MASK = '•';

/** Keep the last four characters of a value, masking the rest. */
export function maskValue(value: string): string {
  const visible = value.replace(/\s/g, '');
  if (visible.length <= 4) return visible;
  return MASK.repeat(visible.length - 4) + visible.slice(-4);
}

/** Mask every run of five or more digits in free text, keeping its last four. */
export function maskDigitRuns(text: string): string {
  return text.replace(/\d{5,}/g, run => MASK.repeat(run.length - 4) + run.slice(-4));
}

function normalizeAccount(account: RawAccount, ownerId: string, includeBankDetails: boolean) {
  const reveal = (value: string) => (includeBankDetails ? value : maskDigitRuns(value));
  const bank =
    account.__typename === 'BankFinancialAccount'
      ? {
          bankNumber: account.bankNumber,
          branchNumber: account.branchNumber,
          accountNumber: reveal(account.accountNumber),
          iban: account.iban ? (includeBankDetails ? account.iban : maskValue(account.iban)) : null,
          swiftCode: account.swiftCode ?? null,
        }
      : null;
  return {
    id: account.id,
    ownerId,
    type: account.type,
    name: reveal(account.name),
    number: reveal(account.number),
    privateOrBusiness: account.privateOrBusiness,
    currencies: account.accountTaxCategories.map(entry => ({
      currency: entry.currency,
      taxCategory: { id: entry.taxCategory.id, name: entry.taxCategory.name },
    })),
    bank,
    cardLastFourDigits: account.__typename === 'CardFinancialAccount' ? account.fourDigits : null,
  };
}

async function listFinancialAccountsHandler(
  input: ListFinancialAccountsInput,
  context: ToolExecutionContext,
): Promise<ToolResult> {
  const includeBankDetails = input.includeBankDetails === true;
  const types = input.types ? new Set<string>(input.types) : null;

  const perOwner = await Promise.all(
    context.readScope.memberBusinessIds.map(async ownerId => {
      const variables: McpListFinancialAccountsQueryVariables = { ownerId };
      const data = await context.client.query<McpListFinancialAccountsQuery>(
        { query: LIST_FINANCIAL_ACCOUNTS_QUERY, variables },
        context.upstream,
      );
      return data.financialAccountsByOwner.map(account =>
        normalizeAccount(account, ownerId, includeBankDetails),
      );
    }),
  );

  const rows = perOwner
    .flat()
    .filter(row => types === null || types.has(row.type))
    .sort(
      (a, b) =>
        a.ownerId.localeCompare(b.ownerId) ||
        a.type.localeCompare(b.type) ||
        a.name.localeCompare(b.name),
    );

  return shapeListResult({
    items: rows,
    itemsKey: 'accounts',
    total: rows.length,
    extra: {
      bankDetails: includeBankDetails ? 'full' : 'masked',
      scope: { memberBusinessIds: context.readScope.memberBusinessIds },
    },
    summarize: (shown, total) =>
      total === 0
        ? 'No financial accounts found for the businesses in scope.'
        : `${total} financial account${total === 1 ? '' : 's'}; showing ${shown}.${includeBankDetails ? '' : ' Account numbers and IBANs are masked to their last four digits; pass includeBankDetails: true for the full values.'}`,
  });
}

export const listFinancialAccountsTool: ToolDefinition<typeof listFinancialAccountsInput> = {
  name: LIST_FINANCIAL_ACCOUNTS_TOOL_NAME,
  description:
    'List the financial accounts of the businesses you are a member of, as on their Accounts tab in the app: bank accounts, credit cards, crypto wallets, deposit and foreign-securities accounts. Each row has its `type`, `name`, `number`, `privateOrBusiness`, the `currencies` it holds with the tax category each is booked to, `bank` details for a bank account (`bankNumber`, `branchNumber`, `accountNumber`, `iban`, `swiftCode`) and `cardLastFourDigits` for a card. ' +
    'Account numbers and IBANs are masked to their last four digits (in the name too) unless you pass `includeBankDetails: true`; ask for them only when the full number is needed, such as filling in payment details. Bank and branch numbers and the SWIFT code are never masked. ' +
    'Ids match the `account` of a transaction and `accountId` in `accounter_get_account_balances`. Read-only. ' +
    resultEnvelopeDescription('accounts') +
    ' ' +
    SCOPE_DESCRIPTION_SUFFIX,
  inputSchema: listFinancialAccountsInput,
  policy: { requiresBusinessScope: true, dataClassification: 'sensitive' },
  handler: listFinancialAccountsHandler,
};
