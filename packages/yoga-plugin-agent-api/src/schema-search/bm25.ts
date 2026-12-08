import { tokenize } from './tokenize.js';

/**
 * BM25F: BM25 over documents with several weighted fields (a name counts for more than a
 * description, a description for more than surrounding context). Small and dependency-free on
 * purpose: a schema is a few thousand short documents, so an in-memory index built at start-up
 * answers in well under a millisecond, deterministically, with nothing to host.
 */

export interface FieldConfig {
  /** How much a hit in this field counts. */
  weight: number;
  /** Length normalisation, 0 (none) to 1 (full). Low for names, high for prose. */
  b: number;
  /**
   * Added for each query term found in this field, whatever its rarity. The word a collection is
   * about is in most of its documents, so its inverse document frequency is next to nothing; in a
   * name it still says what the document is: `searchCharges` answers "charges of a supplier".
   */
  bonus?: number;
}

export interface Bm25Document<Meta> {
  /** Text per field name; a missing field is empty. */
  fields: Record<string, string>;
  /** Multiplies the document's score. */
  boost?: number;
  meta: Meta;
}

export interface Bm25Hit<Meta> {
  meta: Meta;
  score: number;
  /** The share of the query (by term weight) the document matched, 0 to 1. */
  coverage: number;
}

interface IndexedDocument<Meta> {
  meta: Meta;
  boost: number;
  /** term → field → occurrences */
  terms: Map<string, Map<string, number>>;
  lengths: Record<string, number>;
}

const K1 = 1.2;

export class Bm25Index<Meta> {
  private readonly documents: IndexedDocument<Meta>[] = [];
  private readonly postings = new Map<string, number[]>();
  private readonly averageLength: Record<string, number> = {};

  constructor(
    private readonly fieldConfig: Record<string, FieldConfig>,
    documents: Iterable<Bm25Document<Meta>>,
  ) {
    const totals: Record<string, number> = {};
    for (const document of documents) {
      const terms = new Map<string, Map<string, number>>();
      const lengths: Record<string, number> = {};
      for (const [field, text] of Object.entries(document.fields)) {
        if (!this.fieldConfig[field] || !text) {
          continue;
        }
        const tokens = tokenize(text);
        lengths[field] = tokens.length;
        totals[field] = (totals[field] ?? 0) + tokens.length;
        for (const token of tokens) {
          let perField = terms.get(token);
          if (!perField) {
            perField = new Map();
            terms.set(token, perField);
          }
          perField.set(field, (perField.get(field) ?? 0) + 1);
        }
      }
      const id = this.documents.length;
      this.documents.push({ meta: document.meta, boost: document.boost ?? 1, terms, lengths });
      for (const term of terms.keys()) {
        let list = this.postings.get(term);
        if (!list) {
          list = [];
          this.postings.set(term, list);
        }
        list.push(id);
      }
    }
    for (const field of Object.keys(this.fieldConfig)) {
      this.averageLength[field] = (totals[field] ?? 0) / Math.max(this.documents.length, 1);
    }
  }

  get size(): number {
    return this.documents.length;
  }

  /**
   * Documents matching any of the terms, best first. `terms` maps a term to its weight, so an
   * expansion (a synonym) can count for less than a word the caller wrote.
   */
  search(terms: Map<string, number>, limit: number): Bm25Hit<Meta>[] {
    const scores = new Map<number, number>();
    const matched = new Map<number, number>();
    for (const [term, termWeight] of terms) {
      const postings = this.postings.get(term);
      if (!postings) {
        continue;
      }
      const idf = Math.log(
        1 + (this.documents.length - postings.length + 0.5) / (postings.length + 0.5),
      );
      for (const id of postings) {
        const document = this.documents[id]!;
        let frequency = 0;
        let bonus = 0;
        for (const [field, count] of document.terms.get(term)!) {
          const config = this.fieldConfig[field]!;
          const average = this.averageLength[field] || 1;
          const norm = 1 - config.b + config.b * ((document.lengths[field] ?? 0) / average);
          frequency += (config.weight * count) / norm;
          bonus += config.bonus ?? 0;
        }
        const score = termWeight * (idf * (frequency / (K1 + frequency)) + bonus);
        scores.set(id, (scores.get(id) ?? 0) + score);
        matched.set(id, (matched.get(id) ?? 0) + termWeight);
      }
    }

    // A document that covers more of the query beats one that repeats a single word of it.
    let totalWeight = 0;
    for (const weight of terms.values()) {
      totalWeight += weight;
    }
    const hits: Bm25Hit<Meta>[] = [];
    for (const [id, score] of scores) {
      const document = this.documents[id]!;
      const coverage = totalWeight > 0 ? (matched.get(id) ?? 0) / totalWeight : 1;
      hits.push({
        meta: document.meta,
        score: score * document.boost * (0.5 + 0.5 * coverage),
        coverage,
      });
    }
    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, limit);
  }
}

/** Query terms with weights: the caller's own words at 1, each synonym expansion at `synonymWeight`. */
export function queryTerms(
  query: string,
  synonyms: ReadonlyMap<string, readonly string[]> = new Map(),
  synonymWeight = 0.5,
): Map<string, number> {
  const terms = new Map<string, number>();
  for (const term of tokenize(query)) {
    terms.set(term, 1);
  }
  // A copy: synonyms are added while this runs, and a synonym's own synonyms are not followed.
  const written = [...terms.keys()];
  for (const term of written) {
    for (const synonym of synonyms.get(term) ?? []) {
      for (const expanded of tokenize(synonym)) {
        if (!terms.has(expanded)) {
          terms.set(expanded, synonymWeight);
        }
      }
    }
  }
  return terms;
}
