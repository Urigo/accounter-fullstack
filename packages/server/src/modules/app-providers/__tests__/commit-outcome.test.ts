import { GraphQLError } from 'graphql';
import { describe, expect, it } from 'vitest';
import {
  commitMayHaveApplied,
  isUnknownCommitOutcome,
  transactionOutcomeUnknown,
  UnknownCommitOutcomeError,
} from '../commit-outcome.js';

const withCode = (message: string, code: string) => Object.assign(new Error(message), { code });
/** What pg throws for an error Postgres answered with: a SQLSTATE `code` and a `severity` */
const fromPostgres = (message: string, code: string) =>
  Object.assign(new Error(message), { code, severity: 'ERROR' });

describe('commitMayHaveApplied', () => {
  it.each([
    ['the socket dying while the COMMIT is in flight', new Error('Connection terminated unexpectedly')],
    ['a socket error', withCode('read ECONNRESET', 'ECONNRESET')],
    ['SQLSTATE 08007, transaction resolution unknown', withCode('unknown', '08007')],
    ['a connection exception', fromPostgres('connection failure', '08006')],
    ['the server shutting the connection down', fromPostgres('terminating connection', '57P01')],
    ['a broken pipe, whose errno looks like a SQLSTATE', withCode('write EPIPE', 'EPIPE')],
    ['a socket error the connection helpers do not list', withCode('connect ENETUNREACH', 'ENETUNREACH')],
    ['something that is not an error', 'boom'],
  ])('is true for %s', (_what, error) => {
    expect(commitMayHaveApplied(error)).toBe(true);
  });

  it.each([
    ['Postgres rejecting it (a deferred constraint)', fromPostgres('violates foreign key', '23503')],
    ['Postgres rejecting it (a serialization failure)', fromPostgres('could not serialize', '40001')],
    [
      'pg refusing to send it on a broken connection',
      new Error('Client has encountered a connection error and is not queryable'),
    ],
    ['pg refusing to send it on a closed client', new Error('Client was closed and is not queryable')],
  ])('is false for %s', (_what, error) => {
    expect(commitMayHaveApplied(error)).toBe(false);
  });
});

describe('isUnknownCommitOutcome', () => {
  it('recognises the error TenantAwareDBClient throws', () => {
    expect(isUnknownCommitOutcome(transactionOutcomeUnknown(new Error('gone')))).toBe(true);
  });

  it('recognises a raw-pool transaction whose commit outcome is unknown', () => {
    expect(isUnknownCommitOutcome(new UnknownCommitOutcomeError('outcome unknown'))).toBe(true);
  });

  it('recognises SQLSTATE 08007', () => {
    expect(isUnknownCommitOutcome(withCode('unknown', '08007'))).toBe(true);
  });

  it('looks through errors that wrap it', () => {
    const wrapped = new Error('Error storing documents', {
      cause: new GraphQLError('outer', { originalError: transactionOutcomeUnknown(undefined) }),
    });
    expect(isUnknownCommitOutcome(wrapped)).toBe(true);
  });

  it.each([
    ['a commit that saved nothing', new GraphQLError('nothing was saved', {
      extensions: { code: 'TRANSACTION_NOT_COMMITTED' },
    })],
    ['a failed statement', withCode('duplicate key', '23505')],
    ['a plain error', new Error('insert exploded')],
    ['something that is not an error', 'boom'],
  ])('is false for %s', (_what, error) => {
    expect(isUnknownCommitOutcome(error)).toBe(false);
  });
});
