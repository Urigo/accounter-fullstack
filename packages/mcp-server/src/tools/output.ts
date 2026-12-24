import type { ToolResult } from './registry.js';

/**
 * Build a tool result whose payload is visible to *both* kinds of client.
 *
 * The rows go into a `content` text block — which is what a model actually
 * reads — and stay in `structuredContent` for hosts that consume it directly.
 * MCP 2025-06-18: a tool returning structured content SHOULD also return the
 * serialized JSON in a TextContent block.
 *
 * This is deliberately the single place the mirroring happens: a payload in
 * `structuredContent` alone is invisible to a client that ignores unschema'd
 * structured content.
 *
 * The summary leads so the model gets a cheap orientation line before the
 * payload. A tool marked `textOnly` answers with the text alone (see
 * `execute.ts`); every error starts out in this shape.
 */
export function mirroredResult(summary: string, structured: object): ToolResult {
  return {
    content: [
      { type: 'text', text: summary },
      { type: 'text', text: JSON.stringify(structured) },
    ],
    structuredContent: structured,
  };
}
