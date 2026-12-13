import { GraphQLError } from 'graphql';
import { agentClientOf } from '@accounter/yoga-plugin-agent-api';
import type {
  AgentFeedback,
  AgentFeedbackInput,
  AgentFeedbackKind,
  AgentFeedbackStatus,
} from '../../../__generated__/types.js';
import type { IGetAgentFeedbackResult } from '../types.js';

/**
 * Longest value of each stored text, in characters (code points) after trimming. The table's
 * CHECK constraints (`2026-12-08T09-00-00.agent-feedback`) repeat them.
 */
export const AGENT_FEEDBACK_MAX_LENGTH = {
  summary: 500,
  details: 8000,
  subject: 200,
  agentName: 100,
  client: 120,
} as const;

/** How much feedback one caller may send in 24 hours before it is refused. */
export const MAX_AGENT_FEEDBACK_PER_24_HOURS = 50;

export const DEFAULT_AGENT_FEEDBACK_LIMIT = 50;
export const MAX_AGENT_FEEDBACK_LIMIT = 200;

type TextField = Exclude<keyof typeof AGENT_FEEDBACK_MAX_LENGTH, 'client'>;

/** What `submitAgentFeedback` stores of its input: trimmed, with blank optional texts as null. */
export type ValidatedAgentFeedback = {
  kind: AgentFeedbackKind;
  summary: string;
  details: string | null;
  subject: string | null;
  agentName: string | null;
};

function badInput(field: TextField, message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT', field } });
}

/** Characters as Postgres counts them for the CHECKs: code points, not UTF-16 code units. */
function codePoints(text: string): string[] {
  return Array.from(text);
}

function checkLength(field: TextField, text: string): string {
  const max = AGENT_FEEDBACK_MAX_LENGTH[field];
  const { length } = codePoints(text);
  if (length > max) {
    throw badInput(
      field,
      `${field} is ${length} characters long. The limit is ${max}` +
        (field === 'summary' ? ': keep it to one sentence and put the rest in details' : ''),
    );
  }
  return text;
}

function optionalText(field: TextField, value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? checkLength(field, text) : null;
}

/**
 * Trims the texts and checks their lengths. A violation is a `BAD_USER_INPUT` error that names the
 * field and the limit, so the agent can shorten the text and send it again.
 */
export function validateAgentFeedbackInput(input: AgentFeedbackInput): ValidatedAgentFeedback {
  const summary = input.summary.trim();
  if (!summary) {
    throw badInput('summary', 'summary is empty. Say in one sentence what should change');
  }
  return {
    kind: input.kind,
    summary: checkLength('summary', summary),
    details: optionalText('details', input.details),
    subject: optionalText('subject', input.subject),
    agentName: optionalText('agentName', input.agentName),
  };
}

/** The page size of `agentFeedback`: the requested one, kept between 1 and the maximum. */
export function clampAgentFeedbackLimit(limit: number | null | undefined): number {
  if (limit === null || limit === undefined) {
    return DEFAULT_AGENT_FEEDBACK_LIMIT;
  }
  return Math.min(Math.max(limit, 1), MAX_AGENT_FEEDBACK_LIMIT);
}

/**
 * The agent client that sent the request (its `X-Agent-Client` header), or null when it named
 * none. `context` is the resolver's context, which carries Yoga's `request`.
 *
 * `agentClientOf` already bounds the value. It is cut again here, by code point, because this
 * length is the one the column's CHECK enforces.
 */
export function agentClientOfContext(context: unknown): string | null {
  const client = agentClientOf((context as { request?: Request } | null)?.request);
  if (!client) {
    return null;
  }
  return codePoints(client).slice(0, AGENT_FEEDBACK_MAX_LENGTH.client).join('');
}

/**
 * A stored row as the GraphQL `AgentFeedback` type. The owner, the user and the client stay out:
 * the type does not expose them.
 */
export function toAgentFeedback(row: IGetAgentFeedbackResult): AgentFeedback {
  return {
    id: row.id,
    businessId: row.owner_id,
    // Text columns whose CHECK constraints list exactly the values of the two GraphQL enums.
    kind: row.kind as AgentFeedbackKind,
    status: row.status as AgentFeedbackStatus,
    summary: row.summary,
    details: row.details,
    subject: row.subject,
    agentName: row.agent_name,
    createdAt: row.created_at,
  };
}
