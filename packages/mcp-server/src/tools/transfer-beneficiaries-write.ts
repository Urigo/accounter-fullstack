import { z } from 'zod';
import type { McpSetTransferBeneficiaryBusinessMutation } from '../gql/index.js';
import { shapeWriteResult, writeResultDescription } from './output.js';
import type { ToolDefinition, ToolExecutionContext, ToolResult } from './registry.js';
import { WRITE_SCOPE_DESCRIPTION_SUFFIX, writeTargetBusinessIdInput } from './scope-input.js';

/**
 * Write tool: set (or clear) the business a saved transfer beneficiary is.
 *
 * Every later transfer to the beneficiary gets that business as its counterparty, including the
 * first one under a name the directory does not know. The transfers already made are not
 * changed: the next run of the manual automations assigns the ones still without a counterparty.
 */

export const SET_TRANSFER_BENEFICIARY_BUSINESS_TOOL_NAME =
  'accounter_set_transfer_beneficiary_business';

const setTransferBeneficiaryBusinessInput = z.object({
  memberBusinessId: writeTargetBusinessIdInput,
  beneficiaryId: z
    .string()
    .min(1)
    .describe('The saved beneficiary to set: an `id` from accounter_list_transfer_beneficiaries.'),
  businessId: z
    .string()
    .min(1)
    .nullable()
    .describe(
      'The business the beneficiary is (an id from accounter_list_businesses), or null to clear it.',
    ),
});
type SetTransferBeneficiaryBusinessInput = z.infer<typeof setTransferBeneficiaryBusinessInput>;

const SET_TRANSFER_BENEFICIARY_BUSINESS_MUTATION = /* GraphQL */ `
  mutation McpSetTransferBeneficiaryBusiness($id: UUID!, $businessId: UUID) {
    setBankTransferBeneficiaryBusiness(id: $id, businessId: $businessId) {
      id
      ownerId
      name
      account
      business {
        id
        name
      }
    }
  }
`;

async function setTransferBeneficiaryBusinessHandler(
  input: SetTransferBeneficiaryBusinessInput,
  context: ToolExecutionContext,
): Promise<ToolResult> {
  const data = await context.client.mutate<McpSetTransferBeneficiaryBusinessMutation>(
    {
      query: SET_TRANSFER_BENEFICIARY_BUSINESS_MUTATION,
      variables: { id: input.beneficiaryId, businessId: input.businessId },
    },
    context.upstream,
  );

  const updated = data.setBankTransferBeneficiaryBusiness;
  const beneficiary = {
    id: updated.id,
    ownerId: updated.ownerId,
    name: updated.name,
    account: updated.account ?? null,
    business: updated.business ? { id: updated.business.id, name: updated.business.name } : null,
  };

  return shapeWriteResult({
    action: 'set_transfer_beneficiary_business',
    outcome: {
      beneficiaryId: beneficiary.id,
      scope: { memberBusinessIds: context.readScope.memberBusinessIds },
    },
    items: { key: 'beneficiaries', values: [beneficiary] },
    summary: beneficiary.business
      ? `Saved beneficiary "${beneficiary.name}" is now business "${beneficiary.business.name}".`
      : `Cleared the business of saved beneficiary "${beneficiary.name}".`,
  });
}

export const setTransferBeneficiaryBusinessTool: ToolDefinition<
  typeof setTransferBeneficiaryBusinessInput
> = {
  name: SET_TRANSFER_BENEFICIARY_BUSINESS_TOOL_NAME,
  description:
    'Set the business a saved transfer beneficiary is, or clear it with `businessId: null`. ' +
    'Every later foreign transfer to that beneficiary gets the business as its counterparty first, including the first transfer under a name the directory does not know. ' +
    'Transfers already made are left as they are; the next manual automations run assigns those still without a counterparty. ' +
    'Find beneficiaries with `accounter_list_transfer_beneficiaries` and businesses with `accounter_list_businesses`. ' +
    'The echo under `beneficiaries` is the beneficiary as it now stands, `{ id, ownerId, name, account, business }`, alongside `beneficiaryId`. ' +
    writeResultDescription('beneficiaries') +
    ' ' +
    WRITE_SCOPE_DESCRIPTION_SUFFIX,
  inputSchema: setTransferBeneficiaryBusinessInput,
  policy: {
    requiredRoles: ['business_owner', 'accountant'],
    requiresBusinessScope: true,
    dataClassification: 'business',
    mutating: true,
  },
  handler: setTransferBeneficiaryBusinessHandler,
};
