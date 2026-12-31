import { parse } from 'graphql';
import { describe, expect, it } from 'vitest';
import { createConfirmations, operationDigest } from '../src/confirmation.js';

const DELETE = parse(/* GraphQL */ `
  mutation DeleteTag($id: UUID!) {
    deleteTag(id: $id)
  }
`);
const operation = (variables: Record<string, unknown> = { id: 'a' }) => ({
  document: DELETE,
  operationName: 'DeleteTag',
  variables,
});

function confirmations(overrides: { secret?: string; now?: () => number; ttlMs?: number } = {}) {
  return createConfirmations({ secret: 'test-secret', ...overrides });
}

describe('confirmation tokens', () => {
  it('confirm the operation they were issued for', () => {
    const tokens = confirmations();
    const { token } = tokens.issue('user|business', operation());

    expect(tokens.verify(token, 'user|business', operation())).toBe(true);
  });

  it('are checked by any instance that has the same secret', () => {
    const { token } = confirmations().issue('user|business', operation());

    expect(confirmations().verify(token, 'user|business', operation())).toBe(true);
    expect(confirmations({ secret: 'another' }).verify(token, 'user|business', operation())).toBe(
      false,
    );
  });

  it('do not confirm other variables', () => {
    const tokens = confirmations();
    const { token } = tokens.issue('user|business', operation({ id: 'a' }));

    expect(tokens.verify(token, 'user|business', operation({ id: 'b' }))).toBe(false);
  });

  it('do not confirm another document or operation name', () => {
    const tokens = confirmations();
    const { token } = tokens.issue('user|business', operation());

    const other = parse(/* GraphQL */ `
      mutation DeleteTag($id: UUID!) {
        deleteCharge(chargeId: $id)
      }
    `);
    expect(tokens.verify(token, 'user|business', { ...operation(), document: other })).toBe(false);
    expect(tokens.verify(token, 'user|business', { ...operation(), operationName: 'Other' })).toBe(
      false,
    );
  });

  it('do not confirm for another caller or another business', () => {
    const tokens = confirmations();
    const { token } = tokens.issue('user|business', operation());

    expect(tokens.verify(token, 'someone-else|business', operation())).toBe(false);
    expect(tokens.verify(token, 'user|another-business', operation())).toBe(false);
  });

  it('expire', () => {
    let now = 1_000_000;
    const tokens = confirmations({ now: () => now, ttlMs: 60_000 });
    const issued = tokens.issue('user|business', operation());

    expect(issued.expiresAt).toBe(new Date(1_060_000).toISOString());
    now += 59_000;
    expect(tokens.verify(issued.token, 'user|business', operation())).toBe(true);
    now += 2000;
    expect(tokens.verify(issued.token, 'user|business', operation())).toBe(false);
  });

  it('cannot have their lifetime extended by editing them', () => {
    let now = 1_000_000;
    const tokens = confirmations({ now: () => now, ttlMs: 60_000 });
    const { token } = tokens.issue('user|business', operation());
    const [version, , mac] = token.split('.');
    const later = `${version}.${(now + 3_600_000).toString(36)}.${mac}`;

    now += 120_000;
    expect(tokens.verify(later, 'user|business', operation())).toBe(false);
  });

  it.each(['', 'c1', 'c1..', 'c0.abc.def', 'c1.zz.zz.zz', 'not a token', 'c1.!!!.abc'])(
    'refuse the malformed token %j',
    token => {
      expect(confirmations().verify(token, 'user|business', operation())).toBe(false);
    },
  );
});

describe('operationDigest', () => {
  it('is the same for the preview (@dryRun) and for the run it confirms', () => {
    const preview = parse(/* GraphQL */ `
      mutation DeleteTag($id: UUID!) @dryRun {
        deleteTag(id: $id)
      }
    `);

    expect(operationDigest({ ...operation(), document: preview })).toBe(
      operationDigest(operation()),
    );
  });

  it('keeps @atomic apart: it changes what the operation does', () => {
    const atomic = parse(/* GraphQL */ `
      mutation DeleteTag($id: UUID!) @atomic {
        deleteTag(id: $id)
      }
    `);

    expect(operationDigest({ ...operation(), document: atomic })).not.toBe(
      operationDigest(operation()),
    );
  });

  it('ignores formatting, comments and the order of variables', () => {
    const reformatted = parse(`
      # the same thing
      mutation DeleteTag(  $id: UUID!  ) { deleteTag(id: $id) }
    `);
    const digest = (variables: Record<string, unknown>, document = DELETE) =>
      operationDigest({ document, operationName: 'DeleteTag', variables });

    expect(digest({ id: 'a' }, reformatted)).toBe(digest({ id: 'a' }));
    expect(digest({ a: 1, b: { y: 2, x: [1, 2] } })).toBe(digest({ b: { x: [1, 2], y: 2 }, a: 1 }));
    expect(digest({ a: 1, b: undefined })).toBe(digest({ a: 1 }));
  });

  it('tells apart values that only look alike', () => {
    const digest = (variables: Record<string, unknown>) =>
      operationDigest({ document: DELETE, operationName: 'DeleteTag', variables });

    expect(digest({ id: '1' })).not.toBe(digest({ id: 1 }));
    expect(digest({ ids: ['a', 'b'] })).not.toBe(digest({ ids: ['b', 'a'] }));
    expect(digest({ id: null })).not.toBe(digest({ id: 'null' }));
    expect(digest({})).toBe(operationDigest({ document: DELETE, operationName: 'DeleteTag' }));
  });

  it('identifies an upload by its name, size and type', () => {
    const file = (name: string, content: string) =>
      new File([content], name, { type: 'text/plain' });
    const digest = (value: unknown) =>
      operationDigest({ document: DELETE, operationName: 'DeleteTag', variables: { file: value } });

    expect(digest(file('a.txt', 'hello'))).toBe(digest(file('a.txt', 'world')));
    expect(digest(file('a.txt', 'hello'))).not.toBe(digest(file('b.txt', 'hello')));
    expect(digest(file('a.txt', 'hello'))).not.toBe(digest(file('a.txt', 'hello!')));
  });
});
