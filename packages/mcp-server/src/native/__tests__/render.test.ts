import { describe, expect, it } from 'vitest';
import { renderConfirmation, renderErrors, taxonomyCodeOf } from '../render.js';

describe('renderErrors', () => {
  it('keeps the server’s message and adds where and what kind', () => {
    const { text, codes } = renderErrors([
      { message: 'Charge not found', path: ['charge', 0, 'id'], extensions: { code: 'NOT_FOUND' } },
    ]);

    expect(text).toBe('Charge not found (at charge.0.id) [NOT_FOUND]');
    expect(codes).toEqual(['NOT_FOUND']);
  });

  it('numbers several errors and leaves one unnumbered', () => {
    expect(renderErrors([{ message: 'a' }, { message: 'b' }]).text).toBe('1. a\n2. b');
    expect(renderErrors([{ message: 'a' }]).text).toBe('a');
  });

  it('prints the definition an error is about once, after the messages', () => {
    const hint = { coordinate: 'Tag', sdl: 'type Tag {\n  id: UUID!\n}\n' };
    const { text } = renderErrors([
      { message: 'Cannot query field "a" on type "Tag".', extensions: { hint } },
      { message: 'Cannot query field "b" on type "Tag".', extensions: { hint } },
    ]);

    expect(text).toBe(
      [
        '1. Cannot query field "a" on type "Tag".',
        '2. Cannot query field "b" on type "Tag".',
        '',
        'Definition of Tag:',
        'type Tag {\n  id: UUID!\n}',
      ].join('\n'),
    );
  });

  it('lists each code once', () => {
    const { codes } = renderErrors([
      { message: 'a', extensions: { code: 'FORBIDDEN' } },
      { message: 'b', extensions: { code: 'FORBIDDEN' } },
      { message: 'c', extensions: { code: 42 as unknown as string } },
    ]);

    expect(codes).toEqual(['FORBIDDEN']);
  });

  it('maps a path with the function it is given', () => {
    const { text } = renderErrors([{ message: 'x', path: ['e2_charge', 'id'] }], path =>
      path.join(' > '),
    );

    expect(text).toBe('x (at e2_charge > id)');
  });
});

describe('taxonomyCodeOf', () => {
  it.each([
    [['GRAPHQL_VALIDATION_FAILED'], 'VALIDATION_ERROR'],
    [['GRAPHQL_PARSE_FAILED'], 'VALIDATION_ERROR'],
    [['BAD_USER_INPUT'], 'VALIDATION_ERROR'],
    [['OPERATION_TOO_COMPLEX'], 'VALIDATION_ERROR'],
    [['TRANSACTION_UNSUPPORTED'], 'VALIDATION_ERROR'],
    [['UNAUTHENTICATED'], 'AUTHENTICATION_ERROR'],
    [['FORBIDDEN'], 'AUTHORIZATION_ERROR'],
    [['AGENT_FORBIDDEN'], 'AUTHORIZATION_ERROR'],
    [['INTERNAL_SERVER_ERROR'], 'UPSTREAM_ERROR'],
    [[], 'UPSTREAM_ERROR'],
  ] as const)('counts %j as %s', (codes, expected) => {
    expect(taxonomyCodeOf(codes)).toBe(expected);
  });

  it('counts a call the agent can fix as its own mistake first', () => {
    expect(taxonomyCodeOf(['FORBIDDEN', 'GRAPHQL_VALIDATION_FAILED'])).toBe('VALIDATION_ERROR');
  });
});

describe('renderConfirmation', () => {
  const confirmation = {
    token: 'c1.abc.def',
    expiresAt: '2026-12-07T18:00:00.000Z',
    fields: ['Mutation.deleteTag'],
  };

  it('says a previewed change was not saved, and how to apply it', () => {
    const text = renderConfirmation(confirmation, true);

    expect(text).toContain('This change is destructive (Mutation.deleteTag)');
    expect(text).toContain('what follows is a preview of the result. Nothing was saved.');
    expect(text).toContain('tell the user what is about to change');
    expect(text).toContain('exactly the same arguments (without "dryRun") plus "confirm": "c1.abc.def"');
    expect(text).toContain('It is valid until 2026-12-07T18:00:00.000Z.');
  });

  it('sends the agent to the record when the preview says only that it would go through', () => {
    const sentence = 'read the record itself first';

    expect(renderConfirmation(confirmation, true, true)).toContain(sentence);
    expect(renderConfirmation(confirmation, true)).not.toContain(sentence);
    // Nothing was previewed, so there is no preview to call bare.
    expect(renderConfirmation(confirmation, false, true)).not.toContain(sentence);
  });

  it('says when there is no preview, and that nothing ran', () => {
    const text = renderConfirmation({ token: 't', expiresAt: '' }, false);

    expect(text).toContain('It cannot be previewed');
    expect(text).toContain('Nothing has run.');
    expect(text).not.toContain('valid until');
    expect(text).toContain('This change is destructive, so');
  });
});
