import { z } from 'zod';
import type { ToolDefinition } from '../registry.js';

export const SAMPLE_TOOL_NAME = 'accounter_sample';

/**
 * A tool that only answers. The tests of what `executeRegisteredTool` does around every tool
 * (validation, rate limiting, metrics) need one whose own behaviour is not the subject.
 */
export const sampleTool: ToolDefinition = {
  name: SAMPLE_TOOL_NAME,
  description: 'Answers ok.',
  inputSchema: z.object({}),
  policy: { requiresBusinessScope: true, dataClassification: 'business' },
  handler: () => ({ content: [{ type: 'text', text: 'ok' }] }),
};
