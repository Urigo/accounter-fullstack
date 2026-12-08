import { z } from 'zod';
import type { McpListTransferBeneficiariesQuery } from '../gql/index.js';
import { resultEnvelopeDescription, shapeListResult } from './output.js';
import type { ToolDefinition, ToolExecutionContext, ToolResult } from './registry.js';
import { memberBusinessIdsInput, SCOPE_DESCRIPTION_SUFFIX } from './scope-input.js';

/**
 * The saved beneficiaries of the businesses' foreign bank transfers (the payees a bank account
 * keeps on file to send money abroad to), and the business each one is.
 *
 * A transfer to a saved beneficiary whose business is set gets that business as its counterparty
 * before any other signal. So reviewing this list, and setting the business of the beneficiaries
 * that have none with `accounter_set_transfer_beneficiary_business`, is how outgoing transfers
 * get their counterparty without a person picking it each time.
 *
 * Upstream returns every beneficiary in the request's scope; the filters here are applied to that
 * list, as it is short (tens of rows per bank account).
 */

export const LIST_TRANSFER_BENEFICIARIES_TOOL_NAME = 'accounter_list_transfer_beneficiaries';

const listTransferBeneficiariesInput = z.object({
  memberBusinessIds: memberBusinessIdsInput,
  nameContains: z
    .string()
    .min(1)
    .max(100)
    .optional()
    .describe('Case-insensitive substring of the beneficiary name, as the bank holds it.'),
  withoutBusiness: z
    .boolean()
    .optional()
    .describe(
      'true: only the beneficiaries with no business set yet, the ones left to review. false: only those with one.',
    ),
});
type ListTransferBeneficiariesInput = z.infer<typeof listTransferBeneficiariesInput>;

const LIST_TRANSFER_BENEFICIARIES_QUERY = /* GraphQL */ `
  query McpListTransferBeneficiaries {
    bankTransferBeneficiaries {
      id
      ownerId
      name
      account
      bankName
      country
      lastTransferDate
      business {
        id
        name
      }
    }
  }
`;

async function listTransferBeneficiariesHandler(
  input: ListTransferBeneficiariesInput,
  context: ToolExecutionContext,
): Promise<ToolResult> {
  const data = await context.client.query<McpListTransferBeneficiariesQuery>(
    { query: LIST_TRANSFER_BENEFICIARIES_QUERY },
    context.upstream,
  );

  const needle = input.nameContains?.toLowerCase();
  const rows = data.bankTransferBeneficiaries
    .filter(beneficiary => !needle || beneficiary.name.toLowerCase().includes(needle))
    .filter(
      beneficiary =>
        input.withoutBusiness === undefined || !beneficiary.business === input.withoutBusiness,
    )
    .map(beneficiary => ({
      id: beneficiary.id,
      ownerId: beneficiary.ownerId,
      name: beneficiary.name,
      account: beneficiary.account ?? null,
      bankName: beneficiary.bankName ?? null,
      country: beneficiary.country ?? null,
      lastTransferDate: beneficiary.lastTransferDate ?? null,
      business: beneficiary.business
        ? { id: beneficiary.business.id, name: beneficiary.business.name }
        : null,
    }));

  return shapeListResult({
    items: rows,
    itemsKey: 'beneficiaries',
    total: rows.length,
    extra: { scope: { memberBusinessIds: context.readScope.memberBusinessIds } },
    summarize: (shown, total) =>
      `${total} saved beneficiar${total === 1 ? 'y' : 'ies'}; showing ${shown}. \`business\` is null where none is set yet.`,
  });
}

export const listTransferBeneficiariesTool: ToolDefinition<typeof listTransferBeneficiariesInput> =
  {
    name: LIST_TRANSFER_BENEFICIARIES_TOOL_NAME,
    description:
      'List the saved beneficiaries of foreign bank transfers: the payees a bank account keeps on file to send money abroad to (Bank Hapoalim, scraped with the account). ' +
      'Each row is `{ id, ownerId, name, account, bankName, country, lastTransferDate, business }`: `account` is the IBAN or account number, `lastTransferDate` the last transfer the bank recorded to it (YYYY-MM-DD), and `business` the `{ id, name }` it is set to in the directory, or null. ' +
      'A transfer to a beneficiary whose business is set gets that business as its counterparty first, so set the missing ones with `accounter_set_transfer_beneficiary_business`; `withoutBusiness: true` lists exactly those. Most recently paid first. Read-only. ' +
      resultEnvelopeDescription('beneficiaries') +
      ' ' +
      SCOPE_DESCRIPTION_SUFFIX,
    inputSchema: listTransferBeneficiariesInput,
    policy: { requiresBusinessScope: true, dataClassification: 'business' },
    handler: listTransferBeneficiariesHandler,
  };
