import type { GraphQLResolveInfo } from 'graphql';
import { getLogger, serializeError } from '../../../observability/log.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { ledgerGenerationByCharge } from '../../ledger/helpers/ledger-by-charge-type.helper.js';

const { log } = getLogger(import.meta.url);

/**
 * Generates the ledger of the charges that approving expenses created. A charge whose ledger cannot
 * be generated yet (an exchange rate that was not published, a type with no tax category) shows
 * that on its own page, like any other charge: the approval stands.
 */
export async function generateLedgers(
  context: GraphQLModules.ModuleContext,
  chargeIds: readonly string[],
  info: GraphQLResolveInfo,
): Promise<void> {
  const charges = context.injector.get(ChargesProvider);
  for (const chargeId of chargeIds) {
    try {
      const charge = await charges.getChargeByIdLoader.load(chargeId);
      if (charge && !(charge instanceof Error)) {
        await ledgerGenerationByCharge(
          charge,
          { insertLedgerRecordsIfNotExists: true },
          context,
          info,
        );
      }
    } catch (error) {
      log('info', 'employee-expense-ledger-not-generated', {
        chargeId,
        error: serializeError(error),
      });
    }
  }
}
