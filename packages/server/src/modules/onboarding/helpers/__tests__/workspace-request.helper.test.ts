import { GraphQLError } from 'graphql';
import { describe, expect, it } from 'vitest';
import {
  toWorkspaceRequest,
  validateDeclineReason,
  validateWorkspaceRequestInput,
  WORKSPACE_REQUEST_MAX_LENGTH,
} from '../workspace-request.helper.js';

const INPUT = {
  companyName: 'Example Ltd.',
  companyNumber: '515555555',
  banks: 'Bank Hapoalim, Isracard',
};

const refusal = (run: () => unknown): GraphQLError => {
  try {
    run();
  } catch (error) {
    return error as GraphQLError;
  }
  throw new Error('Expected a refusal');
};

describe('validateWorkspaceRequestInput', () => {
  it('trims the texts and stores a blank optional text as null', () => {
    expect(
      validateWorkspaceRequestInput({
        companyName: '  Example Ltd. ',
        companyNumber: ' 515555555 ',
        banks: ' Bank Hapoalim, Isracard\n',
        accountant: '   ',
        note: ' We start in January ',
      }),
    ).toEqual({
      companyName: 'Example Ltd.',
      companyNumber: '515555555',
      banks: 'Bank Hapoalim, Isracard',
      accountant: null,
      note: 'We start in January',
    });
  });

  it('leaves out an accountant and a note that were not sent', () => {
    expect(validateWorkspaceRequestInput(INPUT)).toMatchObject({ accountant: null, note: null });
  });

  it.each(['companyName', 'companyNumber', 'banks'] as const)(
    'refuses a blank %s, naming the field',
    field => {
      const error = refusal(() => validateWorkspaceRequestInput({ ...INPUT, [field]: '  ' }));
      expect(error).toBeInstanceOf(GraphQLError);
      expect(error.extensions).toMatchObject({ code: 'BAD_USER_INPUT', field });
    },
  );

  it.each(['companyName', 'companyNumber', 'banks', 'accountant', 'note'] as const)(
    'refuses a %s longer than the column holds, and takes one at the limit',
    field => {
      const max = WORKSPACE_REQUEST_MAX_LENGTH[field];
      expect(() =>
        validateWorkspaceRequestInput({ ...INPUT, [field]: 'x'.repeat(max) }),
      ).not.toThrow();

      const error = refusal(() =>
        validateWorkspaceRequestInput({ ...INPUT, [field]: 'x'.repeat(max + 1) }),
      );
      expect(error.extensions).toMatchObject({ code: 'BAD_USER_INPUT', field });
      expect(error.message).toContain(String(max));
    },
  );

  it('counts characters as Postgres does: a Hebrew letter or an emoji is one', () => {
    const max = WORKSPACE_REQUEST_MAX_LENGTH.companyNumber;
    expect(() =>
      validateWorkspaceRequestInput({ ...INPUT, companyNumber: '😀'.repeat(max) }),
    ).not.toThrow();
  });
});

describe('validateDeclineReason', () => {
  it('trims the reason and gives null for none', () => {
    expect(validateDeclineReason('  Not a company we can serve yet ')).toBe(
      'Not a company we can serve yet',
    );
    expect(validateDeclineReason('   ')).toBeNull();
    expect(validateDeclineReason(null)).toBeNull();
    expect(validateDeclineReason(undefined)).toBeNull();
  });

  it('refuses a reason longer than the column holds', () => {
    const error = refusal(() =>
      validateDeclineReason('x'.repeat(WORKSPACE_REQUEST_MAX_LENGTH.declineReason + 1)),
    );
    expect(error.extensions).toMatchObject({ code: 'BAD_USER_INPUT', field: 'declineReason' });
  });
});

describe('toWorkspaceRequest', () => {
  it('names the columns as the API does', () => {
    const createdAt = new Date('2026-12-24T10:00:00Z');
    expect(
      toWorkspaceRequest({
        id: 'request-id',
        email: 'asker@example.com',
        company_name: 'Example Ltd.',
        company_number: '515555555',
        banks: 'Bank Hapoalim',
        accountant: null,
        note: 'Hello',
        status: 'DECLINED',
        decline_reason: 'Not yet',
        created_at: createdAt,
        updated_at: createdAt,
        decided_at: createdAt,
        business_id: null,
      }),
    ).toEqual({
      id: 'request-id',
      email: 'asker@example.com',
      companyName: 'Example Ltd.',
      companyNumber: '515555555',
      banks: 'Bank Hapoalim',
      accountant: null,
      note: 'Hello',
      status: 'DECLINED',
      declineReason: 'Not yet',
      createdAt,
      updatedAt: createdAt,
      decidedAt: createdAt,
      businessId: null,
    });
  });
});
