import type { Client, PoolClient } from 'pg';
import type { DemoCharge, DemoCompany } from './company.js';

/**
 * Generates and stores the ledger of the demo company's charges, by asking a running server to:
 * the ledger is the server's own work (`regenerateLedgerRecords`), and writing records here
 * instead would be a second, drifting copy of its rules.
 *
 * The server must run on the seeded database with dev auth (`ALLOW_DEV_AUTH=1`), which a deployed
 * server never has; `userId` is a member of the company with the owner's role.
 */

export interface DemoLedgerOptions {
  /** The server's GraphQL endpoint, e.g. `http://localhost:4000/graphql`. */
  graphqlUrl: string;
  /** The dev-auth user: a `business_users` member of the company. */
  userId: string;
  company: DemoCompany;
  log?: (line: string) => void;
}

export interface DemoLedgerChargeResult {
  charge: DemoCharge;
  /** Why the generation failed outright; null when it produced a ledger. */
  failure: string | null;
  /** Problems the generation reported, such as a business left with a balance. */
  errors: string[];
  balanced: boolean;
  records: number;
  /** What the charge is still missing, as the charges list flags it. */
  missingInfo: string[];
}

export interface DemoLedgerResult {
  charges: DemoLedgerChargeResult[];
  /** Charges that were meant to be complete and are not. Empty when the company is sound. */
  problems: DemoLedgerChargeResult[];
}

const REGENERATE = /* GraphQL */ `
  mutation DemoRegenerateLedger($ids: [UUID!]!) {
    regenerateLedgerRecords(chargeIds: $ids) {
      __typename
      ... on Ledger {
        records {
          id
        }
        balance {
          isBalanced
        }
        validate {
          errors
        }
      }
      ... on CommonError {
        message
      }
    }
  }
`;

const MISSING_INFO = /* GraphQL */ `
  query DemoMissingInfo($ids: [UUID!]!) {
    chargesByIDs(chargeIDs: $ids) {
      id
      validationData {
        missingInfo
      }
    }
  }
`;

type Regenerated =
  | {
      __typename: 'Ledger';
      records: { id: string }[];
      balance: { isBalanced: boolean } | null;
      validate: { errors: string[] };
    }
  | { __typename: 'CommonError'; message: string };

const BATCH = 20;

async function request<T>(
  options: DemoLedgerOptions,
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(options.graphqlUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-dev-auth': options.userId,
      'x-business-scope': options.company.ownerId,
    },
    body: JSON.stringify({ query, variables }),
  });
  const body = (await response.json()) as { data?: T | null; errors?: { message: string }[] };
  if (!body.data) {
    throw new Error(
      `The server answered ${response.status}: ${body.errors?.map(error => error.message).join('; ') ?? 'no data'}`,
    );
  }
  return body.data;
}

export async function generateDemoLedger(options: DemoLedgerOptions): Promise<DemoLedgerResult> {
  const { company, log = () => {} } = options;
  // Oldest first, as the books were kept.
  const charges = [...company.charges].sort((a, b) => a.date.localeCompare(b.date));

  const results: DemoLedgerChargeResult[] = [];
  for (let start = 0; start < charges.length; start += BATCH) {
    const batch = charges.slice(start, start + BATCH);
    const ids = batch.map(charge => charge.id);
    const { regenerateLedgerRecords } = await request<{ regenerateLedgerRecords: Regenerated[] }>(
      options,
      REGENERATE,
      { ids },
    );
    const { chargesByIDs } = await request<{
      chargesByIDs: { id: string; validationData: { missingInfo: string[] } | null }[];
    }>(options, MISSING_INFO, { ids });
    const missing = new Map(
      chargesByIDs.map(charge => [charge.id, charge.validationData?.missingInfo ?? []]),
    );
    for (const [index, charge] of batch.entries()) {
      const generated = regenerateLedgerRecords[index];
      const ledger = generated?.__typename === 'Ledger' ? generated : null;
      results.push({
        charge,
        failure: ledger
          ? null
          : generated?.__typename === 'CommonError'
            ? generated.message
            : 'no result',
        errors: ledger?.validate.errors ?? [],
        balanced: ledger?.balance?.isBalanced ?? false,
        records: ledger?.records.length ?? 0,
        missingInfo: missing.get(charge.id) ?? [],
      });
    }
    log(`ledger: ${Math.min(start + BATCH, charges.length)} of ${charges.length} charges`);
  }

  const problems = results.filter(
    result =>
      !result.charge.attention &&
      (result.failure || result.errors.length || !result.balanced || result.missingInfo.length),
  );
  return { charges: results, problems };
}

/** One line per charge that is not what it was meant to be, for an error message or a log. */
export function describeLedgerProblems(problems: DemoLedgerChargeResult[]): string {
  return problems
    .map(problem => {
      const parts = [
        problem.failure && `failed: ${problem.failure}`,
        problem.errors.length && `errors: ${problem.errors.join(' | ')}`,
        !problem.failure && !problem.balanced && 'not balanced',
        problem.missingInfo.length && `missing: ${problem.missingInfo.join(', ')}`,
      ].filter(Boolean);
      return `  ${problem.charge.date} ${problem.charge.key}: ${parts.join('; ')}`;
    })
    .join('\n');
}

/**
 * Marks the charges the accountant has been through as approved again. Storing a ledger takes an
 * approved charge back to pending, which is right for a real change and not for the first
 * generation of books that were already reviewed.
 */
export async function restoreAccountantApprovals(
  db: Client | PoolClient,
  company: DemoCompany,
): Promise<void> {
  const approved = company.charges
    .filter(charge => charge.accountantStatus === 'APPROVED')
    .map(charge => charge.id);
  await db.query(`SELECT set_config('app.current_business_id', $1, false)`, [company.ownerId]);
  await db.query(
    `UPDATE accounter_schema.charges SET accountant_status = 'APPROVED'
     WHERE owner_id = $1 AND id = ANY($2::uuid[])`,
    [company.ownerId, approved],
  );
}
