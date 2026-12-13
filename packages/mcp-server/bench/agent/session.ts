/**
 * A client for one MCP server that keeps the bill: every tool call it makes is recorded with what
 * it cost the model that would have made it, which is the text of the result.
 */

export type Phase = 'discovery' | 'work';

export interface RecordedCall {
  tool: string;
  phase: Phase;
  /** Characters of result text: what enters the model's context. */
  chars: number;
  ms: number;
  isError: boolean;
}

export interface ToolAnswer {
  text: string;
  isError: boolean;
}

export interface ListedTool {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

interface JsonRpcResponse {
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

export class McpSession {
  readonly calls: RecordedCall[] = [];
  private nextId = 1;

  constructor(private readonly url: string) {}

  private async rpc(method: string, params?: unknown): Promise<Record<string, unknown>> {
    const response = await fetch(this.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: this.nextId++, method, params }),
    });
    const body = (await response.json()) as JsonRpcResponse;
    if (body.error) {
      throw new Error(`${method}: ${body.error.message}`);
    }
    return body.result ?? {};
  }

  /** The handshake. Its `instructions` are in the model's context for the whole session. */
  async initialize(): Promise<{ instructions: string; protocolVersion: string }> {
    const result = await this.rpc('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'accounter-agent-benchmark', version: '1' },
    });
    return {
      instructions: typeof result['instructions'] === 'string' ? result['instructions'] : '',
      protocolVersion: String(result['protocolVersion']),
    };
  }

  async listTools(): Promise<ListedTool[]> {
    const result = await this.rpc('tools/list');
    return (result['tools'] as ListedTool[] | undefined) ?? [];
  }

  private async run(tool: string, args: Record<string, unknown>): Promise<ToolAnswer> {
    const result = await this.rpc('tools/call', { name: tool, arguments: args });
    const content = (result['content'] as Array<{ text?: string }> | undefined) ?? [];
    return {
      text: content.map(part => part.text ?? '').join('\n'),
      isError: result['isError'] === true,
    };
  }

  /** A tool call the agent makes: counted. A failed call throws, after it was counted. */
  async call(
    tool: string,
    args: Record<string, unknown>,
    phase: Phase = 'work',
  ): Promise<ToolAnswer> {
    const started = performance.now();
    const answer = await this.run(tool, args);
    this.calls.push({
      tool,
      phase,
      chars: answer.text.length,
      ms: Math.round(performance.now() - started),
      isError: answer.isError,
    });
    if (answer.isError) {
      throw new Error(`${tool} failed: ${answer.text.slice(0, 400)}`);
    }
    return answer;
  }

  /** A call the benchmark makes for itself (to choose parameters): not counted. */
  async peek(tool: string, args: Record<string, unknown>): Promise<ToolAnswer> {
    const answer = await this.run(tool, args);
    if (answer.isError) {
      throw new Error(`${tool} failed: ${answer.text.slice(0, 400)}`);
    }
    return answer;
  }

  /** The calls made since `mark`, and a new mark. */
  since(mark: number): RecordedCall[] {
    return this.calls.slice(mark);
  }

  get mark(): number {
    return this.calls.length;
  }
}

/**
 * The JSON a per-capability tool mirrors after its summary line. Those tools return the same
 * payload twice (as `structuredContent` and as text); the text is what a model reads.
 */
export function mirroredJson<T>(text: string): T {
  const start = text.indexOf('\n');
  return JSON.parse(start === -1 ? text : text.slice(start + 1)) as T;
}
