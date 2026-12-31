import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IGetAgentFeedbackByIdParams,
  IGetAgentFeedbackByIdQuery,
  IGetAgentFeedbackParams,
  IGetAgentFeedbackQuery,
  IInsertAgentFeedbackParams,
  IInsertAgentFeedbackQuery,
  IUpdateAgentFeedbackStatusParams,
  IUpdateAgentFeedbackStatusQuery,
} from '../types.js';

// The anti-spam cap is part of the insert, so one statement both checks and writes: nothing is
// read first and acted on later. The count is of the caller's rows of the last 24 hours. For a
// user that is every row carrying their user id that the request can read. A caller without a user
// row (an API key) shares one count with the other such callers of its business.
// Two inserts racing at the cap can both get in. That is acceptable for an anti-spam limit.
const insertAgentFeedback = sql<IInsertAgentFeedbackQuery>`
  INSERT INTO accounter_schema.agent_feedback
    (owner_id, user_id, kind, summary, details, subject, agent_name, client)
  SELECT
    $ownerId!::uuid,
    $userId::uuid,
    $kind!::text,
    $summary!::text,
    $details::text,
    $subject::text,
    $agentName::text,
    $client::text
  WHERE (
    SELECT count(*)
    FROM accounter_schema.agent_feedback
    WHERE created_at > now() - interval '24 hours'
      AND CASE
        WHEN $userId::uuid IS NULL THEN user_id IS NULL AND owner_id = $ownerId!::uuid
        ELSE user_id = $userId::uuid
      END
  ) < $maxInLast24Hours!::int
  RETURNING *;`;

// Newest first. The id breaks ties between rows of one transaction timestamp (ids are uuidv7, so
// it follows insertion too).
const getAgentFeedback = sql<IGetAgentFeedbackQuery>`
  SELECT *
  FROM accounter_schema.agent_feedback
  WHERE owner_id = ANY($ownerIds!::uuid[])
    AND ($status::text IS NULL OR status = $status::text)
  ORDER BY created_at DESC, id DESC
  LIMIT $limit!;`;

const getAgentFeedbackById = sql<IGetAgentFeedbackByIdQuery>`
  SELECT *
  FROM accounter_schema.agent_feedback
  WHERE id = $id!
    AND owner_id = ANY($ownerIds!::uuid[]);`;

const updateAgentFeedbackStatus = sql<IUpdateAgentFeedbackStatusQuery>`
  UPDATE accounter_schema.agent_feedback
  SET status = $status!
  WHERE id = $id!
    AND owner_id = $ownerId!
  RETURNING *;`;

/**
 * Feedback agents send about the API. Every query names the businesses it covers, and the table's
 * RLS policies hold the same line: reads within the request's business scope, writes on its write
 * target.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class AgentFeedbackProvider {
  constructor(private db: TenantAwareDBClient) {}

  /** Stores one piece of feedback. Returns undefined when the caller is over the 24-hour cap. */
  public async insertAgentFeedback(params: IInsertAgentFeedbackParams) {
    const [row] = await insertAgentFeedback.run(params, this.db);
    return row;
  }

  /** Feedback of the given businesses, newest first. */
  public async getAgentFeedback(params: IGetAgentFeedbackParams) {
    return getAgentFeedback.run(params, this.db);
  }

  /** One piece of feedback, if it belongs to one of the given businesses. */
  public async getAgentFeedbackById(params: IGetAgentFeedbackByIdParams) {
    const [row] = await getAgentFeedbackById.run(params, this.db);
    return row;
  }

  /** Sets the triage state. Returns undefined when the business has no feedback with that id. */
  public async updateAgentFeedbackStatus(params: IUpdateAgentFeedbackStatusParams) {
    const [row] = await updateAgentFeedbackStatus.run(params, this.db);
    return row;
  }
}
