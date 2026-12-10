/**
 * The transport's own smoke tool.
 *
 * It proves the list-tools / dispatch path end-to-end and exposes NO production capability.
 * The tools a model uses are in `native/tools.ts`.
 */

/** JSON Schema (draft-07 subset) describing a tool's input. */
export interface ToolInputSchema {
  type: 'object';
  properties?: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
}

/** MCP tool descriptor as returned by `tools/list`. */
export interface ToolDescriptor {
  name: string;
  description: string;
  inputSchema: ToolInputSchema;
}

/** MCP `tools/call` result content block. */
export interface ToolTextContent {
  type: 'text';
  text: string;
}

export interface ToolCallResult {
  content: ToolTextContent[];
  isError?: boolean;
}

export const SMOKE_TOOL_NAME = 'accounter_smoke_ping';

export const smokeTool: ToolDescriptor = {
  name: SMOKE_TOOL_NAME,
  description:
    'Internal connectivity smoke test. Echoes the provided message back. Not a production capability — used only to verify the MCP transport is reachable.',
  inputSchema: {
    type: 'object',
    properties: {
      message: {
        type: 'string',
        description: 'Text to echo back.',
      },
    },
    additionalProperties: false,
  },
};

/**
 * Transport-level tools advertised by `tools/list`, *in addition to* the tool
 * registry. Deliberately empty.
 *
 * The smoke tool stays dispatchable — `tools/call` still routes
 * `accounter_smoke_ping` (see `handler.ts`), so connectivity checks and the
 * documented smoke test keep working — but it is no longer advertised to the
 * model. Two reasons:
 *
 *  - It is an internal diagnostic that echoes a string. Advertising it spends
 *    the first slot in `tools/list` (ordering is a prompt-engineering lever) on
 *    a non-capability, ahead of `accounter_search`, which is where a model
 *    should start.
 *  - It short-circuits dispatch *before* the tool pipeline — no policy
 *    evaluation, rate limiting, or metrics. Harmless for an echo, but not
 *    something to put in front of the model as if it were a normal tool.
 */
export const listedTools: readonly ToolDescriptor[] = [];

/** Execute the smoke tool. Pure and side-effect free — no upstream calls. */
export function runSmokeTool(args: unknown): ToolCallResult {
  const message =
    typeof args === 'object' &&
    args !== null &&
    typeof (args as { message?: unknown }).message === 'string'
      ? (args as { message: string }).message
      : '';
  return {
    content: [{ type: 'text', text: `pong: ${message}` }],
    isError: false,
  };
}
