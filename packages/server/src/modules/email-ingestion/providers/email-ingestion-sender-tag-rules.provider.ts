import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteSenderTagRuleQuery,
  IGetSenderTagRulesQuery,
  IGetSenderTagRulesResult,
  IInsertSenderTagRuleQuery,
  IUpdateSenderTagRuleActiveQuery,
} from '../types.js';

// Postgres unique_violation, raised by the unique index on (owner_id, sender_email, tag_id).
const PG_UNIQUE_VIOLATION = '23505';

const getSenderTagRules = sql<IGetSenderTagRulesQuery>`
  SELECT id, owner_id, sender_email, tag_id, is_active, created_at, updated_at
    FROM accounter_schema.email_ingestion_sender_tag_rules
   WHERE owner_id = ANY($ownerIds::uuid[])
   ORDER BY sender_email ASC, created_at ASC
`;

// Inserts only when the tag belongs to the same owner: the SELECT yields no row for a
// missing or foreign tag, so nothing is inserted and the caller reports it.
const insertSenderTagRule = sql<IInsertSenderTagRuleQuery>`
  INSERT INTO accounter_schema.email_ingestion_sender_tag_rules (owner_id, sender_email, tag_id)
  SELECT $ownerId, $senderEmail, t.id
    FROM accounter_schema.tags t
   WHERE t.id = $tagId
     AND t.owner_id = $ownerId
  RETURNING id, owner_id, sender_email, tag_id, is_active, created_at, updated_at
`;

// Updates and deletes name the write-target business explicitly, the same rule the
// table RLS enforces, so they stay scoped on a connection that bypasses RLS.
const updateSenderTagRuleActive = sql<IUpdateSenderTagRuleActiveQuery>`
  UPDATE accounter_schema.email_ingestion_sender_tag_rules
     SET is_active = $isActive
   WHERE id = $id
     AND owner_id = accounter_schema.get_current_business_id()
  RETURNING id, owner_id, sender_email, tag_id, is_active, created_at, updated_at
`;

const deleteSenderTagRule = sql<IDeleteSenderTagRuleQuery>`
  DELETE FROM accounter_schema.email_ingestion_sender_tag_rules
   WHERE id = $id
     AND owner_id = accounter_schema.get_current_business_id()
  RETURNING id
`;

export type SenderTagRuleMutationResult =
  { success: true; rule: IGetSenderTagRulesResult } | { success: false; message: string };

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === PG_UNIQUE_VIOLATION
  );
}

/**
 * Manages the rules that tag charges created by v2 email ingestion according to the
 * email's sender. The control step reads them (see
 * `EmailIngestionControlProvider.getSenderTagIds`); this provider is the tenant-facing
 * side.
 *
 * Everything goes through TenantAwareDBClient, so the table's tenant RLS applies:
 * reads are limited to the businesses in scope, and writes to the business the request
 * is scoped to (X-Business-Scope), the same convention as every other tenant write.
 * Reads also filter on the scope and updates/deletes on the write-target business in
 * the SQL itself, so they hold on a connection that bypasses RLS. A rule of another
 * business therefore looks like a missing one.
 *
 * `senderEmail` must already be normalized by the caller (see
 * `normalizeSenderRuleEmail`); the table's check constraint rejects a value that is
 * not lower-case and trimmed.
 */
@Injectable({ scope: Scope.Operation })
export class EmailIngestionSenderTagRulesProvider {
  constructor(private db: TenantAwareDBClient) {}

  async listRules(ownerIds: readonly string[]): Promise<IGetSenderTagRulesResult[]> {
    if (ownerIds.length === 0) {
      return [];
    }
    return getSenderTagRules.run({ ownerIds: [...ownerIds] }, this.db);
  }

  async createRule(args: {
    ownerId: string;
    senderEmail: string;
    tagId: string;
  }): Promise<SenderTagRuleMutationResult> {
    try {
      const rows = await insertSenderTagRule.run(args, this.db);
      if (rows.length === 0) {
        return { success: false, message: 'Tag not found' };
      }
      return { success: true, rule: rows[0] };
    } catch (err) {
      if (isUniqueViolation(err)) {
        return {
          success: false,
          message: `A rule already tags mail from ${args.senderEmail} with this tag`,
        };
      }
      throw err;
    }
  }

  async setRuleActive(id: string, isActive: boolean): Promise<SenderTagRuleMutationResult> {
    const rows = await updateSenderTagRuleActive.run({ id, isActive }, this.db);
    if (rows.length === 0) {
      return { success: false, message: 'Rule not found or not authorized' };
    }
    return { success: true, rule: rows[0] };
  }

  async deleteRule(id: string): Promise<boolean> {
    const rows = await deleteSenderTagRule.run({ id }, this.db);
    return rows.length > 0;
  }
}
