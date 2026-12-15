import type { GraphQLResolveInfo } from 'graphql';
import { getLogger, serializeError } from '../../../observability/log.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { ledgerGenerationByCharge } from '../helpers/ledger-by-charge-type.helper.js';
import { LedgerProvider } from '../providers/ledger.provider.js';
import { LedgerModule } from '../types.js';

const { warn } = getLogger(import.meta.url);

/**
 * The charge's stored ledger records. With `generateIfMissing`, a charge with none has its ledger
 * generated and stored first, so this answer, and every field of the response that reads it, is
 * the stored result and not the empty ledger from before.
 *
 * The generation runs once per charge per request, however many fields ask (the charge view reads
 * `ledger` under two aliases), and the provider stores it under the charge's lock, so requests that
 * run at once store it once.
 */
async function loadChargeLedgerRecords(
  charge: IGetChargesByIdsResult,
  generateIfMissing: boolean,
  context: GraphQLModules.ModuleContext,
  info: GraphQLResolveInfo,
) {
  const ledgerProvider = context.injector.get(LedgerProvider);
  const stored = await ledgerProvider.getLedgerRecordsByChargesIdLoader.load(charge.id);
  if (!generateIfMissing || stored.length > 0) {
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
