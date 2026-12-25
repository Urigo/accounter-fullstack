import type { GraphQLResolveInfo } from 'graphql';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_CLIENT_HEADER } from '@accounter/yoga-plugin-agent-api';
import type { IGetChargesByIdsResult } from '../../../charges/types.js';
import { ledgerGenerationByCharge } from '../../helpers/ledger-by-charge-type.helper.js';
import { LedgerProvider } from '../../providers/ledger.provider.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../types.js';
import { commonChargeLedgerResolver } from '../common.resolver.js';

vi.mock('../../helpers/ledger-by-charge-type.helper.js', () => ({
  ledgerGenerationByCharge: vi.fn(),
}));

/**
 * `Charge.ledger(generateIfMissing: true)`: a charge with no stored records has its ledger generated
 * and stored before the records are answered, so the records, and every field of the response that
 * reads them, are the stored result. It used to happen in `Ledger.validate`, after the records and
 * the count had been read: the first view of a charge showed no ledger, and the two fields that
 * select `validate` each stored a copy.
 */

type LedgerResolver = (
  parent: IGetChargesByIdsResult,
  args: { generateIfMissing?: boolean | null },
  context: GraphQLModules.ModuleContext,
  info: GraphQLResolveInfo,
) => Promise<{ records: IGetLedgerRecordsByChargesIdsResult[] }>;

const resolveLedger = commonChargeLedgerResolver.ledger as unknown as LedgerResolver;

const charge = { id: '00000000-0000-4000-8000-0000000000c2' } as IGetChargesByIdsResult;
const info = {} as GraphQLResolveInfo;
const record = (id: string, invoiceDate: string) =>
  ({ id, charge_id: charge.id, invoice_date: invoiceDate }) as IGetLedgerRecordsByChargesIdsResult;

/** One request: one LedgerProvider, whose stored records the generation fills in. */
function request(
  initial: IGetLedgerRecordsByChargesIdsResult[],
  headers: HeadersInit = {},
  { readOnly = false } = {},
) {
  let stored = initial;
  const provider = new LedgerProvider({} as never, {} as never);
  provider.getLedgerRecordsByChargesIdLoader = {
    load: vi.fn(async () => stored),
  } as unknown as LedgerProvider['getLedgerRecordsByChargesIdLoader'];
  const context = {
    injector: {
      get: (token: unknown) =>
        token === LedgerProvider
          ? provider
          : {
              getVerifiedAdminContext: async () => ({ ownerId: 'owner' }),
              adminContextByOwnerIdLoader: { load: async () => null },
              // TenantAwareDBClient: whether the caller is a read-only member
              isReadOnly: async () => readOnly,
            },
    },
    request: new Request('http://localhost/graphql', { headers }),
  } as unknown as GraphQLModules.ModuleContext;
  const store = (records: IGetLedgerRecordsByChargesIdsResult[]) => {
    stored = records;
  };
  return { context, store };
}

describe('Charge.ledger', () => {
  beforeEach(() => {
    vi.mocked(ledgerGenerationByCharge).mockReset();
  });

  it('answers the stored records as they are by default, generating nothing', async () => {
    const { context } = request([]);
    const result = await resolveLedger(charge, {}, context, info);
    expect(result.records).toEqual([]);
    expect(ledgerGenerationByCharge).not.toHaveBeenCalled();
  });

  it('stores the first ledger before answering, once for every field that asks', async () => {
    const { context, store } = request([]);
    const generated = [record('a', '2024-01-01'), record('b', '2024-02-01')];
    vi.mocked(ledgerGenerationByCharge).mockImplementation(async () => {
      store(generated);
      return null;
    });

    // `ledger` and `errorsLedger: ledger`, as the charge view selects them.
    const [ledger, errorsLedger] = await Promise.all([
      resolveLedger(charge, { generateIfMissing: true }, context, info),
      resolveLedger(charge, { generateIfMissing: true }, context, info),
    ]);

    expect(ledgerGenerationByCharge).toHaveBeenCalledTimes(1);
    expect(ledgerGenerationByCharge).toHaveBeenCalledWith(
      charge,
      { insertLedgerRecordsIfNotExists: true },
      context,
      info,
    );
    // Newest invoice date first.
    expect(ledger.records.map(r => r.id)).toEqual(['b', 'a']);
    expect(errorsLedger.records.map(r => r.id)).toEqual(['b', 'a']);
  });

  it('stores nothing for a charge of another business than the one the request works in', async () => {
    const { context } = request([]);
    const result = await resolveLedger(
      { ...charge, owner_id: 'another-owner' } as IGetChargesByIdsResult,
      { generateIfMissing: true },
      context,
      info,
    );
    expect(result.records).toEqual([]);
    expect(ledgerGenerationByCharge).not.toHaveBeenCalled();
  });

  it('generates nothing for a charge that has records', async () => {
    const { context } = request([record('a', '2024-01-01')]);
    const result = await resolveLedger(charge, { generateIfMissing: true }, context, info);
    expect(result.records.map(r => r.id)).toEqual(['a']);
    expect(ledgerGenerationByCharge).not.toHaveBeenCalled();
  });

  it('still answers, with no records, when the generation fails', async () => {
    const { context } = request([]);
    vi.mocked(ledgerGenerationByCharge).mockRejectedValue(new Error('missing exchange rate'));
    const result = await resolveLedger(charge, { generateIfMissing: true }, context, info);
    expect(result.records).toEqual([]);
  });

  describe('for a read-only member', () => {
    it('ignores generateIfMissing: answers the stored records, none included, and stores nothing', async () => {
      const { context } = request([], {}, { readOnly: true });
      const result = await resolveLedger(charge, { generateIfMissing: true }, context, info);
      expect(result.records).toEqual([]);
      expect(ledgerGenerationByCharge).not.toHaveBeenCalled();
    });

    it('answers a charge that has records like anyone', async () => {
      const { context } = request([record('a', '2024-01-01')], {}, { readOnly: true });
      const result = await resolveLedger(charge, { generateIfMissing: true }, context, info);
      expect(result.records.map(r => r.id)).toEqual(['a']);
    });
  });

  describe('for an agent', () => {
    const agent = { [AGENT_CLIENT_HEADER]: 'claude' };

    it('refuses generateIfMissing with a pointer to the read and to regenerateLedgerRecords', async () => {
      const { context } = request([], agent);
      const answer = resolveLedger(charge, { generateIfMissing: true }, context, info);
      await expect(answer).rejects.toMatchObject({
        extensions: { code: 'AGENT_CLOSED_ARGUMENT', chargeId: charge.id },
      });
      await expect(answer).rejects.toThrow(/regenerateLedgerRecords\(chargeIds: \["[^"]+"\]\)/);
      expect(ledgerGenerationByCharge).not.toHaveBeenCalled();
    });

    it('refuses it for a charge that has records as well, so the answer does not vary', async () => {
      const { context } = request([record('a', '2024-01-01')], agent);
      await expect(
        resolveLedger(charge, { generateIfMissing: true }, context, info),
      ).rejects.toMatchObject({ extensions: { code: 'AGENT_CLOSED_ARGUMENT' } });
    });

    it('answers the plain read', async () => {
      const { context } = request([record('a', '2024-01-01')], agent);
      const result = await resolveLedger(charge, {}, context, info);
      expect(result.records.map(r => r.id)).toEqual(['a']);
    });
  });
});
