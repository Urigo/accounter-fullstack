import { GraphQLError } from 'graphql';
import { describe, expect, it } from 'vitest';
import {
  AGENT_FEEDBACK_MAX_LENGTH,
  agentClientOfContext,
  clampAgentFeedbackLimit,
  DEFAULT_AGENT_FEEDBACK_LIMIT,
  MAX_AGENT_FEEDBACK_LIMIT,
  toAgentFeedback,
  validateAgentFeedbackInput,
} from '../helpers/agent-feedback.helper.js';
import type { IGetAgentFeedbackResult } from '../types.js';

function rejection(run: () => unknown): GraphQLError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(GraphQLError);
    return error as GraphQLError;
  }
  throw new Error('expected the call to throw');
}

describe('validateAgentFeedbackInput', () => {
  it('trims every text and keeps the kind', () => {
    expect(
      validateAgentFeedbackInput({
        kind: 'MISSING_CAPABILITY',
        summary: '  Add a filter by tag to allCharges  ',
        details: '\n I had to page through every charge. \n',
        subject: ' Query.allCharges ',
        agentName: ' claude ',
      }),
    ).toEqual({
      kind: 'MISSING_CAPABILITY',
      summary: 'Add a filter by tag to allCharges',
      details: 'I had to page through every charge.',
      subject: 'Query.allCharges',
      agentName: 'claude',
    });
  });

  it('stores absent, null and blank optional texts as null', () => {
    expect(validateAgentFeedbackInput({ kind: 'IDEA', summary: 'x' })).toEqual({
      kind: 'IDEA',
      summary: 'x',
      details: null,
      subject: null,
      agentName: null,
    });
    expect(
      validateAgentFeedbackInput({
        kind: 'IDEA',
        summary: 'x',
        details: null,
        subject: '',
        agentName: '   ',
      }),
    ).toMatchObject({ details: null, subject: null, agentName: null });
  });

  it.each(['', '   ', '\n\t'])('refuses an empty summary (%j)', summary => {
    const error = rejection(() => validateAgentFeedbackInput({ kind: 'BUG', summary }));

    expect(error.extensions).toEqual({ code: 'BAD_USER_INPUT', field: 'summary' });
    expect(error.message).toContain('summary is empty');
  });

  const fields = ['summary', 'details', 'subject', 'agentName'] as const;

  it.each(fields)('accepts %s at its limit and refuses one character more', field => {
    const max = AGENT_FEEDBACK_MAX_LENGTH[field];
    const input = (length: number) => ({
      kind: 'BUG' as const,
      summary: 'x',
      [field]: 'a'.repeat(length),
    });

    expect(validateAgentFeedbackInput(input(max))[field]).toHaveLength(max);

    const error = rejection(() => validateAgentFeedbackInput(input(max + 1)));
    expect(error.extensions).toEqual({ code: 'BAD_USER_INPUT', field });
    expect(error.message).toContain(`${field} is ${max + 1} characters long. The limit is ${max}`);
  });

  it('has the limits the feature was specified with', () => {
    expect(AGENT_FEEDBACK_MAX_LENGTH).toMatchObject({
      summary: 500,
      details: 8000,
      subject: 200,
      agentName: 100,
    });
  });

  it('measures the length after trimming', () => {
    const summary = `  ${'a'.repeat(AGENT_FEEDBACK_MAX_LENGTH.summary)}  `;

    expect(validateAgentFeedbackInput({ kind: 'BUG', summary }).summary).toHaveLength(
      AGENT_FEEDBACK_MAX_LENGTH.summary,
    );
  });

  it('counts characters the way the column CHECK does: an emoji is one', () => {
    // 500 code points, 1000 UTF-16 code units.
    const summary = '🙂'.repeat(AGENT_FEEDBACK_MAX_LENGTH.summary);

    expect(validateAgentFeedbackInput({ kind: 'PRAISE', summary }).summary).toBe(summary);
    expect(
      rejection(() => validateAgentFeedbackInput({ kind: 'PRAISE', summary: `${summary}🙂` }))
        .extensions.code,
    ).toBe('BAD_USER_INPUT');
  });
});

describe('clampAgentFeedbackLimit', () => {
  it.each([
    [undefined, DEFAULT_AGENT_FEEDBACK_LIMIT],
    [null, DEFAULT_AGENT_FEEDBACK_LIMIT],
    [1, 1],
    [50, 50],
    [200, 200],
    [201, MAX_AGENT_FEEDBACK_LIMIT],
    [100_000, MAX_AGENT_FEEDBACK_LIMIT],
    [0, 1],
    [-5, 1],
  ])('%j becomes %j', (requested, effective) => {
    expect(clampAgentFeedbackLimit(requested)).toBe(effective);
  });

  it('defaults to 50 and stops at 200', () => {
    expect(DEFAULT_AGENT_FEEDBACK_LIMIT).toBe(50);
    expect(MAX_AGENT_FEEDBACK_LIMIT).toBe(200);
  });
});

describe('agentClientOfContext', () => {
  const contextWith = (headers: Record<string, string>) => ({
    request: new Request('http://localhost/graphql', { headers }),
  });

  it('reads the X-Agent-Client header, trimmed', () => {
    expect(agentClientOfContext(contextWith({ 'X-Agent-Client': ' accounter-mcp/1.2.0 ' }))).toBe(
      'accounter-mcp/1.2.0',
    );
  });

  it('is null without the header and without a request', () => {
    expect(agentClientOfContext(contextWith({}))).toBeNull();
    expect(agentClientOfContext({})).toBeNull();
    expect(agentClientOfContext(null)).toBeNull();
  });

  it('is unknown for a header that names nothing: sending it is what marks an agent', () => {
    expect(agentClientOfContext(contextWith({ 'x-agent-client': '   ' }))).toBe('unknown');
  });

  it('never returns more than the column holds', () => {
    const client = agentClientOfContext(contextWith({ 'x-agent-client': 'c'.repeat(5000) }));

    expect(client).toMatch(/^c+$/);
    expect(client!.length).toBeLessThanOrEqual(AGENT_FEEDBACK_MAX_LENGTH.client);
  });
});

describe('toAgentFeedback', () => {
  const row: IGetAgentFeedbackResult = {
    id: '01900000-0000-7000-8000-000000000001',
    created_at: new Date('2026-12-08T09:00:00Z'),
    updated_at: new Date('2026-12-08T10:00:00Z'),
    owner_id: '00000000-0000-0000-0000-0000000005a1',
    user_id: '00000000-0000-4000-8000-0000000007b1',
    kind: 'CONFUSING',
    summary: 'Say which date allCharges filters by',
    details: 'I assumed the transaction date.',
    subject: 'Query.allCharges',
    agent_name: 'claude',
    client: 'accounter-mcp/1.2.0',
    status: 'ACKNOWLEDGED',
  };

  it('maps a row to the GraphQL type, field by field', () => {
    expect(toAgentFeedback(row)).toEqual({
      id: row.id,
      businessId: row.owner_id,
      kind: 'CONFUSING',
      summary: 'Say which date allCharges filters by',
      details: 'I assumed the transaction date.',
      subject: 'Query.allCharges',
      agentName: 'claude',
      status: 'ACKNOWLEDGED',
      createdAt: row.created_at,
    });
  });

  it('leaves out what the type does not expose: user, client, update time', () => {
    expect(Object.keys(toAgentFeedback(row)).sort()).toEqual(
      [
        'agentName',
        'businessId',
        'createdAt',
        'details',
        'id',
        'kind',
        'status',
        'subject',
        'summary',
      ].sort(),
    );
  });

  it('keeps null optional columns null', () => {
    expect(
      toAgentFeedback({ ...row, details: null, subject: null, agent_name: null }),
    ).toMatchObject({ details: null, subject: null, agentName: null });
  });
});
