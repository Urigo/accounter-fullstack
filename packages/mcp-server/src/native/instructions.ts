import type { BusinessMembership, McpAuthContext } from '../auth/identity.js';
import { ALL_BUSINESSES, businessLabel } from './business.js';
import {
  FEEDBACK_TOOL_NAME,
  MUTATE_TOOL_NAME,
  QUERY_TOOL_NAME,
  SEARCH_TOOL_NAME,
} from './tools.js';

/**
 * What the server tells a model about itself when a session opens (`instructions` of
 * `initialize`, and of `server/discover`).
 *
 * It is the one piece of prose every session is given before any tool is chosen, so it carries
 * what no single tool description can: the order to use the tools in, and whose books the user
 * can work in. Clients cut long instructions, some at about 500 characters, so the first
 * paragraph has to stand on its own.
 *
 * It is built per caller: naming the user's businesses here saves the lookup call every session
 * used to start with, and lets the model pass `business` by name from the first call.
 */

/** Longest instructions a client is known to keep whole. */
export const MAX_INSTRUCTIONS_LENGTH = 4096;
const MAX_NAMED_BUSINESSES = 12;

export interface InstructionsOptions {
  /** Whether `accounter_mutate` is offered on this deployment. */
  writeToolsEnabled: boolean;
  /** Whether the previous, per-capability tools are still in the tool list. */
  legacyToolsListed?: boolean;
}

export function buildInstructions(auth: McpAuthContext, options: InstructionsOptions): string {
  const lead =
    `Accounter is the user's accounting system, and its GraphQL API is how you work in it. ` +
    `Find first, then act: ${SEARCH_TOOL_NAME} returns the part of the schema a task needs (say the task in plain words), ` +
    `${QUERY_TOOL_NAME} reads` +
    (options.writeToolsEnabled ? `, ${MUTATE_TOOL_NAME} changes data.` : '.') +
    ` Never guess a field name. ` +
    `When something is missing, wrong or took too many calls, report it with ${FEEDBACK_TOOL_NAME}.`;

  const paragraphs = [lead, businessesParagraph(auth, options)];

  paragraphs.push(
    [
      'Working well:',
      `- Select only the fields you need. Results are compact tables; a long one is cut and says how to continue.`,
      `- For a count, a total or a breakdown, add "reduce" to the query. Do not read rows to add them up yourself.`,
      `- To do the same thing for many items, pass "each" (one call), not one call per item.`,
      `- ${SEARCH_TOOL_NAME} also returns ready-made operations for common tasks: run one by name when it fits.`,
      ...(options.writeToolsEnabled
        ? [
            `- Before a change you are unsure of, run it with "dryRun": it shows the result and saves nothing.`,
            `- A destructive change (a delete, a merge, anything that cannot be put back) returns a preview and a token instead of running. Tell the user what it will do, and send it again with "confirm" only when they agree.`,
            `- To attach a file on your disk and you have a shell, do not send it as base64: call createDocumentUploadTarget, run the curl command it returns, then pass its fileUrl to batchUploadDocumentsFromUrls.`,
          ]
        : [`- This connection is read-only: there is no tool that changes data.`]),
      `- An error names what is wrong and includes the definition it is about. Fix the operation and send it again; do not retry it unchanged.`,
      ...(options.legacyToolsListed
        ? [
            `- Every other accounter_* tool is deprecated and listed only for pages built on it. Use the tools named above.`,
          ]
        : []),
    ].join('\n'),
  );

  paragraphs.push(
    `${FEEDBACK_TOOL_NAME} goes to the people who build this API, and it is how it gets better for you: ` +
      'send a note when a task needed something the schema does not offer, when a description or an error led you the wrong way, or when a result was larger or took more calls than it should have. ' +
      "One sentence is enough. Describe the problem, never the user's data.",
  );

  return paragraphs.join('\n\n').slice(0, MAX_INSTRUCTIONS_LENGTH);
}

/**
 * A business by name, with its id. The id is the business's own row in its books (the owner of
 * its charges and accounts), which a filter or an input sometimes asks for, and looking it up
 * would cost a call.
 */
function named(membership: BusinessMembership): string {
  const label = businessLabel(membership);
  return label === membership.memberBusinessId
    ? `"${label}"`
    : `"${label}" (id ${membership.memberBusinessId})`;
}

function businessesParagraph(auth: McpAuthContext, options: InstructionsOptions): string {
  const memberships = auth.memberships;
  if (memberships.length === 0) {
    return 'This user does not belong to a business in Accounter yet, so there is no data to read.';
  }
  if (memberships.length === 1) {
    return `The user works in one business: ${named(memberships[0]!)}. Every call is about it; there is no need to pass "business".`;
  }
  const names = memberships.slice(0, MAX_NAMED_BUSINESSES).map(named).join(', ');
  const more =
    memberships.length > MAX_NAMED_BUSINESSES
      ? ` and ${memberships.length - MAX_NAMED_BUSINESSES} more`
      : '';
  return (
    `The user works in ${memberships.length} businesses: ${names}${more}. Each has its own books, so pass "business" (the name is enough) on every ${QUERY_TOOL_NAME}` +
    (options.writeToolsEnabled ? ` and ${MUTATE_TOOL_NAME}` : '') +
    ` call. If the user did not say which one they mean, ask. A read can pass "${ALL_BUSINESSES}" to cover all of them.` +
    ` An id here is the business's own record in its books, for a filter or an input that asks for it.`
  );
}
