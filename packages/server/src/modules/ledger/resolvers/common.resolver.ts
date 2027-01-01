import { GraphQLError, type GraphQLResolveInfo } from 'graphql';
import { agentClientOf } from '@accounter/yoga-plugin-agent-api';
import { getLogger, serializeError } from '../../../observability/log.js';
import { isReadOnlyAuth } from '../../../shared/helpers/read-only-role.js';
import { readOnlyAccessError } from '../../auth/helpers/read-only-access.helper.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { getChargeLedgerContext } from '../helpers/charge-business.helper.js';
import { ledgerGenerationByCharge } from '../helpers/ledger-by-charge-type.helper.js';
import { LedgerProvider } from '../providers/ledger.provider.js';
import { LedgerModule } from '../types.js';

const { warn } = getLogger(import.meta.url);

/**
 * `generateIfMissing: true` stores ledger records from a read. Agents read through a query tool
 * that is meant to change nothing, and a change to the books reaches them only through a mutation
 * marked `@agent`, so the argument is closed to them. Refused before anything is generated, in
 * every case (with a variable as well as a literal), so the answer does not depend on whether the
 * charge happens to have records.
 */
function refuseAgentLedgerGeneration(
  context: GraphQLModules.ModuleContext,
  chargeId: string,
): void {
  if (!agentClientOf((context as { request?: Request }).request)) {
    return;
  }
  throw new GraphQLError(
    `Not applied: Charge.ledger(generateIfMissing: true) stores the charge's ledger, and agents change the books only through mutations. Ask for Charge.ledger without the argument to read the stored records (and validate, to see what a fresh generation would store), or call regenerateLedgerRecords(chargeIds: ["${chargeId}"]) to store the generated ledger.`,
    { extensions: { code: 'AGENT_CLOSED_ARGUMENT', chargeId } },
  );
}

/**
 * The charge's stored ledger records. With `generateIfMissing`, a charge with none has its ledger
 * generated and stored first, so this answer, and every field of the response that reads it, is
 * the stored result and not the empty ledger from before.
 *
 * The generation runs once per charge per request, however many fields ask (the charge view reads
 * `ledger` under two aliases), and the provider stores it under the charge's lock, so requests that
 * run at once store it once.
 *
 * Credentials that only read are refused the argument. A read-only member (`demo_viewer`) is not:
 * the web app sends it on every charge it opens, so for that caller it is ignored and the answer is
 * the stored records, which may be none.
 */
async function loadChargeLedgerRecords(
  charge: IGetChargesByIdsResult,
  generateIfMissing: boolean,
  context: GraphQLModules.ModuleContext,
  info: GraphQLResolveInfo,
) {
  let mayStore = false;
  if (generateIfMissing) {
    refuseAgentLedgerGeneration(context, charge.id);
    const auth = await context.injector.get(AuthContextProvider).getAuthContext();
    if (auth?.readOnly) {
      throw readOnlyAccessError();
    }
    mayStore = !isReadOnlyAuth(auth);
  }
  const ledgerProvider = context.injector.get(LedgerProvider);
  const stored = await ledgerProvider.getLedgerRecordsByChargesIdLoader.load(charge.id);
  if (!mayStore || stored.length > 0) {
    return stored;
  }

  // Generated with another business's settings, the records would be wrong: leave them to a request
  // that works in the charge's own business.
  const { canGenerate } = await getChargeLedgerContext(charge, context.injector);
  if (!canGenerate) {
    return stored;
  }

  await ledgerProvider.generateInitialLedgerOnce(charge.id, async () => {
    try {
      await ledgerGenerationByCharge(
        charge,
        { insertLedgerRecordsIfNotExists: true },
        context,
        info,
      );
    } catch (error) {
      // The ledger stays empty and the read still answers: validate reports why it cannot generate.
      warn('Failed to store the initial ledger of a charge', {
        chargeId: charge.id,
        error: serializeError(error),
      });
    }
  });
  return ledgerProvider.getLedgerRecordsByChargesIdLoader.load(charge.id);
}

export const commonChargeLedgerResolver: LedgerModule.ChargeResolvers = {
  ledger: async (DbCharge, { generateIfMissing }, context, info) => {
    const ledgerRecords = await loadChargeLedgerRecords(
      DbCharge,
      generateIfMissing ?? false,
      context,
      info,
    );

    return {
      records: [...ledgerRecords].sort((a, b) => (a.invoice_date < b.invoice_date ? 1 : -1)),
      charge: DbCharge,
      errors: [],
    };
  },
};
