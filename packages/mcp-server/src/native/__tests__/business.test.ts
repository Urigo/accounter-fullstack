import { describe, expect, it } from 'vitest';
import { buildAuthContext, type McpAuthContext } from '../../auth/identity.js';
import type { AuthPrincipal } from '../../auth/token.js';
import { ToolInputError } from '../../errors/taxonomy.js';
import { ALL_BUSINESSES, businessLabel, resolveBusiness, scopeLabel } from '../business.js';

/**
 * `business` is how a call says whose books it is about. A wrong resolution reads or changes
 * another business's data, so what matters here is that one value never stands for two
 * businesses, and that a refusal names the choices.
 */

const PRINCIPAL: AuthPrincipal = {
  subject: 'user-1',
  issuer: 'https://tenant.auth0.com/',
  audience: 'aud',
  scopes: [],
  email: null,
  expiresAt: undefined,
  claims: { sub: 'user-1' },
};

/** The id of the n-th membership of `authFor`. */
const idOf = (n: number) => `aa000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** A caller who belongs to one business per name given, in order. */
function authFor(...names: Array<string | null | undefined>): McpAuthContext {
  return buildAuthContext(
    PRINCIPAL,
    names.map((businessName, index) => ({
      memberBusinessId: idOf(index + 1),
      roleId: 'business_owner',
      businessName,
    })),
  );
}

const THREE = authFor('The Guild Ltd', 'Guild Café', 'Acme');
const LISTED = '"The Guild Ltd", "Guild Café", "Acme"';
const NOT_YOURS =
  '"business" is the business whose books you are working in; a customer or supplier is a filter of the query itself.';

const READ = { write: false };
const WRITE = { write: true };

const errorOf = (run: () => unknown): Error => {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  throw new Error('nothing was thrown');
};

describe('resolveBusiness', () => {
  describe('when no business is named', () => {
    it.each([READ, WRITE])('needs no narrowing for a caller with one business (%o)', options => {
      expect(resolveBusiness(authFor('Acme'), undefined, options)).toBeUndefined();
      expect(resolveBusiness(authFor('Acme'), '  ', options)).toBeUndefined();
    });

    it('needs no narrowing for a caller with no business: the server decides what they see', () => {
      expect(resolveBusiness(authFor(), undefined, READ)).toBeUndefined();
    });

    it('asks a caller with several which one a read is for, offering "all"', () => {
      for (const business of [undefined, '', '   ']) {
        const error = errorOf(() => resolveBusiness(THREE, business, READ));

        expect(error).toBeInstanceOf(ToolInputError);
        expect(error.message).toBe(
          `You act for 3 businesses: ${LISTED}. Pass "business" with one of them, or "all" to read across all of them.`,
        );
      }
    });

    it('asks which one a write is for, without offering "all"', () => {
      expect(errorOf(() => resolveBusiness(THREE, undefined, WRITE)).message).toBe(
        `You act for 3 businesses: ${LISTED}. Pass "business" with one of them.`,
      );
    });
  });

  describe('"all"', () => {
    it('lets a read cover every business, whatever its case', () => {
      expect(ALL_BUSINESSES).toBe('all');
      for (const business of ['all', 'ALL', ' All ']) {
        expect(resolveBusiness(THREE, business, READ)).toBeUndefined();
      }
    });

    it('is refused for a write when the caller has several businesses', () => {
      const error = errorOf(() => resolveBusiness(THREE, 'all', WRITE));

      expect(error).toBeInstanceOf(ToolInputError);
      expect(error.message).toBe(
        `A change is made in one business. Pass "business" with one of: ${LISTED}.`,
      );
    });

    it('is the one business for a write when the caller has only one', () => {
      expect(resolveBusiness(authFor('Acme'), 'all', WRITE)).toBeUndefined();
    });
  });

  describe('by id', () => {
    it.each([READ, WRITE])('resolves a business the caller belongs to (%o)', options => {
      expect(resolveBusiness(THREE, idOf(2), options)).toEqual([idOf(2)]);
    });

    it('takes the id in any case, and returns it as the membership has it', () => {
      expect(resolveBusiness(THREE, ` ${idOf(3).toUpperCase()} `, WRITE)).toEqual([idOf(3)]);
    });

    it('refuses the id of a business the caller does not belong to', () => {
      const error = errorOf(() => resolveBusiness(THREE, idOf(9), READ));

      expect(error).toBeInstanceOf(ToolInputError);
      expect(error.message).toBe(
        `"${idOf(9)}" is not a business you act for. Yours: ${LISTED}. ${NOT_YOURS}`,
      );
    });

    it('resolves a business that has no name', () => {
      expect(resolveBusiness(authFor(null, 'Acme'), idOf(1), WRITE)).toEqual([idOf(1)]);
    });
  });

  describe('by name', () => {
    it.each<[string, string, number]>([
      ['the name as it is', 'Acme', 3],
      ['another case', 'aCME', 3],
      ['spaces around it', '  Acme ', 3],
      ['no accent', 'guild cafe', 2],
      ['a composed accent for a decomposed one', 'Guild Café', 2],
      ['other punctuation', 'the-guild, ltd.', 1],
      ['a part of the name that only one business has', 'caf', 2],
      ['a word that only one business has', 'ltd', 1],
    ])('resolves %s', (_name, business, expected) => {
      expect(resolveBusiness(THREE, business, READ)).toEqual([idOf(expected)]);
      expect(resolveBusiness(THREE, business, WRITE)).toEqual([idOf(expected)]);
    });

    it('takes the business whose whole name it is over one that contains it', () => {
      const auth = authFor('Acme Holdings', 'Acme', 'Acme Europe');

      expect(resolveBusiness(auth, 'acme', WRITE)).toEqual([idOf(2)]);
    });

    it('refuses a part of a name that several businesses have, and lists those', () => {
      const error = errorOf(() => resolveBusiness(THREE, 'guild', WRITE));

      expect(error).toBeInstanceOf(ToolInputError);
      expect(error.message).toBe(
        '"guild" matches 2 of your businesses: "The Guild Ltd", "Guild Café". Use the full name or the id.',
      );
    });

    it("refuses a name that is none of the caller's businesses, and lists them all", () => {
      const error = errorOf(() => resolveBusiness(THREE, 'Globex', READ));

      expect(error).toBeInstanceOf(ToolInputError);
      expect(error.message).toBe(
        `"Globex" is not a business you act for. Yours: ${LISTED}. ${NOT_YOURS}`,
      );
    });

    it('refuses a wrong name from a caller with one business, rather than taking it for theirs', () => {
      expect(errorOf(() => resolveBusiness(authFor('Acme'), 'Globex', WRITE)).message).toBe(
        `"Globex" is not a business you act for. Yours: "Acme". ${NOT_YOURS}`,
      );
    });

    it('never picks one of several businesses for a value without a letter or a digit', () => {
      for (const business of ['?', '...', '—']) {
        expect(() => resolveBusiness(THREE, business, WRITE)).toThrow(ToolInputError);
      }
    });

    it('lists a business that has no name by its id', () => {
      expect(
        errorOf(() => resolveBusiness(authFor(null, '  ', 'Acme'), undefined, WRITE)).message,
      ).toBe(
        `You act for 3 businesses: "${idOf(1)}", "${idOf(2)}", "Acme". Pass "business" with one of them.`,
      );
    });

    // Two businesses can carry one name. The message then says "use the id" and shows the name
    // twice, with no id to use. How to show them is a wording decision, so the module is left.
    it.fails('gives the ids to choose by when two businesses have the same name', () => {
      const message = errorOf(() =>
        resolveBusiness(authFor('Acme', 'Acme'), 'Acme', WRITE),
      ).message;

      expect(message).toContain(idOf(1));
      expect(message).toContain(idOf(2));
    });

    it.todo(
      'a caller with no business gets a message that says so (today it ends "Yours: ." / "one of: .")',
    );
  });
});

describe('scopeLabel', () => {
  const auth = authFor('The Guild', null, 'Acme');

  it('names the businesses of a scope, in the order of the scope', () => {
    expect(scopeLabel(auth, [idOf(3), idOf(1)])).toBe('Acme, The Guild');
  });

  it('shows the id of a business without a name, and of one the caller does not belong to', () => {
    expect(scopeLabel(auth, [idOf(1), idOf(2), idOf(9)])).toBe(`The Guild, ${idOf(2)}, ${idOf(9)}`);
  });

  it('is empty for an empty scope', () => {
    expect(scopeLabel(auth, [])).toBe('');
  });
});

describe('businessLabel', () => {
  it('is the name, trimmed', () => {
    expect(
      businessLabel({ memberBusinessId: idOf(1), roleId: 'accountant', businessName: ' Acme ' }),
    ).toBe('Acme');
  });

  it.each([null, undefined, '', '   '])('is the id when the name is %j', businessName => {
    expect(businessLabel({ memberBusinessId: idOf(1), roleId: 'accountant', businessName })).toBe(
      idOf(1),
    );
  });
});
