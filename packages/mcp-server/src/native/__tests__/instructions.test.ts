import { describe, expect, it } from 'vitest';
import { buildAuthContext, type McpAuthContext } from '../../auth/identity.js';
import type { AuthPrincipal } from '../../auth/token.js';
import {
  buildInstructions,
  MAX_INSTRUCTIONS_LENGTH,
  type InstructionsOptions,
} from '../instructions.js';

/**
 * The instructions are the only prose every session reads before it picks a tool. The tests hold
 * what a model acts on: which tools are named, whose books it may work in and how to say so, and
 * the two lengths a client may cut at.
 */

/** Some clients keep only about this much of the instructions. */
const FIRST_PARAGRAPH_LIMIT = 512;

const PRINCIPAL: AuthPrincipal = {
  subject: 'user-1',
  issuer: 'https://tenant.auth0.com/',
  audience: 'aud',
  scopes: [],
  email: null,
  expiresAt: undefined,
  claims: { sub: 'user-1' },
};

const idOf = (n: number) => `aa000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** A caller who belongs to one business per name given, in order. */
function authFor(...names: Array<string | null>): McpAuthContext {
  return buildAuthContext(
    PRINCIPAL,
    names.map((businessName, index) => ({
      memberBusinessId: idOf(index + 1),
      roleId: 'business_owner',
      businessName,
    })),
  );
}

const numbered = (count: number) =>
  Array.from({ length: count }, (_, index) => `Business ${String(index + 1).padStart(2, '0')}`);

const WRITE: InstructionsOptions = { writeToolsEnabled: true };
const READ_ONLY: InstructionsOptions = { writeToolsEnabled: false };

const paragraphsOf = (text: string) => text.split('\n\n');

describe('buildInstructions', () => {
  describe('the first paragraph', () => {
    const CALLERS: Record<string, McpAuthContext> = {
      'no business': authFor(),
      'one business': authFor('The Guild'),
      'three businesses': authFor('The Guild', 'Guild Holdings', 'Acme'),
      'fourteen businesses': authFor(...numbered(14)),
    };
    const VARIANTS: Array<[string, InstructionsOptions]> = Object.keys(CALLERS).flatMap(caller =>
      [WRITE, READ_ONLY, { writeToolsEnabled: true, legacyToolsListed: true }].map(
        (options): [string, InstructionsOptions] => [caller, options],
      ),
    );

    it.each(VARIANTS)('fits what a client keeps of it: %s, %o', (caller, options) => {
      const first = paragraphsOf(buildInstructions(CALLERS[caller]!, options))[0]!;

      expect(first.length).toBeLessThanOrEqual(FIRST_PARAGRAPH_LIMIT);
      expect(first).not.toContain('\n');
    });

    it.each(VARIANTS)(
      'names the tools to use and the order to use them in: %s, %o',
      (caller, options) => {
        const first = paragraphsOf(buildInstructions(CALLERS[caller]!, options))[0]!;

        expect(first).toContain('accounter_search');
        expect(first).toContain('accounter_query');
        expect(first).toContain('accounter_feedback');
        expect(first.indexOf('accounter_search')).toBeLessThan(first.indexOf('accounter_query'));
        expect(first.includes('accounter_mutate')).toBe(options.writeToolsEnabled);
      },
    );
  });

  describe('whose books', () => {
    it('tells a model there is nothing to read when the user has no business', () => {
      const text = buildInstructions(authFor(), WRITE);

      expect(paragraphsOf(text)[1]).toBe(
        'This user does not belong to a business in Accounter yet, so there is no data to read.',
      );
      expect(text).not.toContain('pass "business"');
    });

    it('names the one business and says "business" is not needed', () => {
      const text = buildInstructions(authFor('The Guild'), WRITE);

      expect(paragraphsOf(text)[1]).toBe(
        `The user works in one business: "The Guild" (id ${idOf(1)}). Every call is about it; there is no need to pass "business".`,
      );
      // Nothing to choose between, so nothing about choosing.
      expect(text).not.toContain('"all"');
    });

    it('names several businesses and tells the model to pass "business" on every call', () => {
      const text = buildInstructions(authFor('The Guild', 'Guild Holdings', 'Acme'), WRITE);

      expect(paragraphsOf(text)[1]).toBe(
        `The user works in 3 businesses: "The Guild" (id ${idOf(1)}), "Guild Holdings" (id ${idOf(2)}), "Acme" (id ${idOf(3)}). ` +
          'Each has its own books, so pass "business" (the name is enough) on every accounter_query and accounter_mutate call. ' +
          'If the user did not say which one they mean, ask. A read can pass "all" to cover all of them. ' +
          "An id here is the business's own record in its books, for a filter or an input that asks for it.",
      );
    });

    it('does not send a read-only connection to the mutate tool for its businesses', () => {
      const paragraph = paragraphsOf(
        buildInstructions(authFor('The Guild', 'Guild Holdings'), READ_ONLY),
      )[1]!;

      expect(paragraph).toContain('on every accounter_query call.');
      expect(paragraph).not.toContain('accounter_mutate');
    });

    it('shows a business without a name by its id, once, which "business" also takes', () => {
      expect(paragraphsOf(buildInstructions(authFor(null), WRITE))[1]).toContain(
        `one business: "${idOf(1)}". `,
      );
      expect(paragraphsOf(buildInstructions(authFor('Acme', null), WRITE))[1]).toContain(
        `"Acme" (id ${idOf(1)}), "${idOf(2)}". `,
      );
    });

    describe('with more businesses than it names', () => {
      it('names the first twelve and counts the rest', () => {
        const names = numbered(14);
        const paragraph = paragraphsOf(buildInstructions(authFor(...names), WRITE))[1]!;

        expect(paragraph).toContain('The user works in 14 businesses: ');
        for (const name of names.slice(0, 12)) {
          expect(paragraph).toContain(`"${name}"`);
        }
        expect(paragraph).toContain(`"Business 12" (id ${idOf(12)}) and 2 more. `);
        expect(paragraph).not.toContain('Business 13');
        expect(paragraph).not.toContain('Business 14');
      });

      it('names all of twelve, and says "1 more" for thirteen', () => {
        const twelve = paragraphsOf(buildInstructions(authFor(...numbered(12)), WRITE))[1]!;
        const thirteen = paragraphsOf(buildInstructions(authFor(...numbered(13)), WRITE))[1]!;

        expect(twelve).toContain(`"Business 12" (id ${idOf(12)}). `);
        expect(twelve).not.toContain(' more');
        expect(thirteen).toContain(`"Business 12" (id ${idOf(12)}) and 1 more. `);
      });
    });
  });

  describe('with and without the mutate tool', () => {
    const auth = authFor('The Guild');

    it('explains dry runs and confirmations when changes are possible', () => {
      const text = buildInstructions(auth, WRITE);

      expect(text).toContain('accounter_mutate changes data.');
      expect(text).toContain('"dryRun"');
      expect(text).toContain('"confirm"');
      expect(text).not.toContain('read-only');
    });

    it('says the connection is read-only, and names no tool or option that changes data', () => {
      const text = buildInstructions(auth, READ_ONLY);

      expect(text).toContain('- This connection is read-only: there is no tool that changes data.');
      expect(text).not.toContain('accounter_mutate');
      expect(text).not.toContain('dryRun');
      expect(text).not.toContain('confirm');
    });

    it('differs in nothing else', () => {
      const withWrites = buildInstructions(auth, WRITE).split('\n');
      const readOnly = buildInstructions(auth, READ_ONLY).split('\n');
      const onlyIn = (a: string[], b: string[]) => a.filter(line => !b.includes(line));

      // The lead, and the lines about changes for the one line about there being none.
      expect(onlyIn(withWrites, readOnly)).toHaveLength(4);
      expect(onlyIn(readOnly, withWrites)).toHaveLength(2);
    });

    it('sends a model with a shell to the direct upload instead of base64, only when it can attach', () => {
      const withWrites = buildInstructions(auth, WRITE);

      expect(withWrites).toContain('createDocumentUploadTarget');
      expect(withWrites).toContain('batchUploadDocumentsFromUrls');
      expect(buildInstructions(auth, READ_ONLY)).not.toContain('createDocumentUploadTarget');
    });
  });

  describe('legacyToolsListed', () => {
    const DEPRECATED = /^- Every other accounter_\* tool is deprecated\b/;

    it('adds one line that sends the model away from the other accounter_* tools', () => {
      const auth = authFor('The Guild');
      const withLegacy = buildInstructions(auth, { ...WRITE, legacyToolsListed: true }).split('\n');
      const without = buildInstructions(auth, WRITE).split('\n');

      expect(withLegacy.filter(line => DEPRECATED.test(line))).toHaveLength(1);
      expect(withLegacy.filter(line => !DEPRECATED.test(line))).toEqual(without);
    });

    it.each([undefined, false])('leaves it out when the option is %j', legacyToolsListed => {
      const text = buildInstructions(authFor('The Guild'), { ...READ_ONLY, legacyToolsListed });

      expect(text).not.toMatch(/deprecated/i);
    });
  });

  describe('length', () => {
    it('is four paragraphs, whole, for a caller with ordinary business names', () => {
      const names = Array.from(
        { length: 14 },
        (_, index) => `Long Named Holdings and Partners International (${index + 1}) Ltd`,
      );
      const text = buildInstructions(authFor(...names), { ...WRITE, legacyToolsListed: true });

      expect(text.length).toBeLessThan(MAX_INSTRUCTIONS_LENGTH);
      expect(paragraphsOf(text)).toHaveLength(4);
      expect(text).toBe(text.trim());
      expect(text.endsWith('.')).toBe(true);
    });

    it.each([
      ['fourteen businesses', numbered(14)],
      [
        'names of 400 characters',
        Array.from({ length: 14 }, (_, index) => `${index}`.padEnd(400, 'x')),
      ],
      ['one name of 10,000 characters', ['y'.repeat(10_000)]],
    ])('never exceeds what a client keeps whole: %s', (_name, names) => {
      for (const options of [WRITE, READ_ONLY, { ...WRITE, legacyToolsListed: true }]) {
        const text = buildInstructions(authFor(...names), options);

        expect(text.length).toBeLessThanOrEqual(MAX_INSTRUCTIONS_LENGTH);
        expect(paragraphsOf(text)[0]!.length).toBeLessThanOrEqual(FIRST_PARAGRAPH_LIMIT);
      }
    });

    it('has the limit it promises', () => {
      expect(MAX_INSTRUCTIONS_LENGTH).toBe(4096);
    });
  });
});
