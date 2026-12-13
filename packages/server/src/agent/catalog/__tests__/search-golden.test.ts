import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasSchema, loadCatalogSearch, needsSchema } from './catalog-search.js';

interface GoldenIntent {
  /** The task scenario the wording comes from; 0 for general. */
  scenario: number;
  intent: string;
  /** Operation names and schema coordinates, any one of which serves the intent. */
  expect: string[];
}

interface Golden {
  intents: GoldenIntent[];
  /** Searches that are about nothing Accounter does. */
  negatives: string[];
  /** Wordings whose first operation must be one of `first`. */
  leads: { intent: string; first: string[] }[];
  /** Requests that only read: no mutation may come back in full. */
  readOnly: string[];
}

const golden = JSON.parse(
  readFileSync(new URL('./search-golden.json', import.meta.url), 'utf8'),
) as Golden;

/** The share of intents that must find one of their answers. */
const MIN_RECALL = 0.9;

/**
 * Search quality on the real schema and the real catalog: each intent is searched on its own, as
 * an agent would send it, and is a hit when one of its answers is among the operations or the
 * coordinates that come back.
 *
 * The fix for a miss is a description, a note or a name that uses the caller's word, and only then
 * a synonym. Rewording the intent fixes nothing.
 */
describe.skipIf(!hasSchema)(needsSchema('agent search on golden intents'), () => {
  const answersOf = (intent: string) => {
    const result = loadCatalogSearch().search.search({ intents: [intent] });
    return {
      result,
      found: [...result.operations.map(operation => operation.name), ...result.coordinates],
    };
  };

  it('has between 50 and 70 intents, each asked once', () => {
    const intents = golden.intents.map(({ intent }) => intent);

    expect(intents.length).toBeGreaterThanOrEqual(50);
    expect(intents.length).toBeLessThanOrEqual(70);
    expect(intents.filter((intent, index) => intents.indexOf(intent) !== index)).toEqual([]);
    expect(golden.negatives).toHaveLength(5);
  });

  it('expects only answers that exist', () => {
    const { search } = loadCatalogSearch();
    const operationNames = new Set(search.operations.map(operation => operation.name));
    const coordinates = [
      ...new Set(golden.intents.flatMap(({ expect: answers }) => answers)),
    ].filter(answer => !operationNames.has(answer));

    // A coordinate that is misspelled, or hidden from agents, can never be found.
    expect(search.search({ coordinates, budget: 60_000 }).unknown).toEqual([]);
  });

  it(`finds an answer for at least ${MIN_RECALL * 100}% of the intents`, () => {
    const misses = golden.intents.flatMap(({ intent, expect: answers }) => {
      const { found } = answersOf(intent);
      return answers.some(answer => found.includes(answer))
        ? []
        : [`"${intent}" wanted ${answers.join(' | ')}, got ${found.slice(0, 8).join(', ') || 'nothing'}`];
    });
    const recall = 1 - misses.length / golden.intents.length;
    if (misses.length) {
      console.warn(
        `agent search recall ${(recall * 100).toFixed(1)}% (${misses.length} of ${golden.intents.length} missed):\n  ${misses.join('\n  ')}`,
      );
    }

    expect(recall, misses.join('\n')).toBeGreaterThanOrEqual(MIN_RECALL);
  });

  it('leads with the right operation for the wordings agents used', () => {
    const wrong = golden.leads.flatMap(({ intent, first }) => {
      const lead = answersOf(intent).result.operations[0]?.name;
      return lead && first.includes(lead)
        ? []
        : [`"${intent}" wanted ${first.join(' | ')} first, got ${lead ?? 'nothing'}`];
    });

    expect(wrong).toEqual([]);
  });

  it('offers no mutation in full for a request that only reads', () => {
    const offered = golden.readOnly.flatMap(intent =>
      answersOf(intent)
        .result.operations.filter(operation => operation.kind === 'mutation')
        .map(operation => `"${intent}" got ${operation.name}`),
    );

    expect(offered).toEqual([]);
  });

  it('returns nothing for a search that is about something else', () => {
    const answered = golden.negatives.flatMap(intent => {
      const { result, found } = answersOf(intent);
      return result.sdl === null && !result.operations.length && !result.notes.length
        ? []
        : [`"${intent}" got ${[...found, ...result.notes.map(note => `note ${note.id}`)].join(', ')}`];
    });

    expect(answered).toEqual([]);
  });
});
