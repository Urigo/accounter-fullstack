import { namedKeys, unusedKey } from './settings-draft.js';
import type { StatementsSettings } from './settings-types.js';

/**
 * Brings the settings someone else saved into a draft of the same year, so neither person's work
 * is dropped. Both started from `base`, the settings the draft was read from:
 *
 * - What only one side changed is taken from that side, down to a single field of a row, a cell of
 *   a table or a paragraph of a note.
 * - Where both changed the same field, the draft's value stays and the other one is reported, for
 *   the person to compare: nothing disappears without being shown.
 * - What one side removed and the other edited stays, as edited, and is reported.
 * - Rows and notes are matched by their keys. Two that were added under one key are two: the
 *   draft's gets a key of its own.
 */
export type MergeConflict = {
  /** Where it is, from the top of the settings: property names, and the keys of rows and notes */
  path: string[];
  /**
   * `both-changed`: the draft's value stayed, `other` is what the other person saved.
   * `removed-here` / `removed-there`: one side removed it and the other edited it, so it stayed.
   */
  kind: 'both-changed' | 'removed-here' | 'removed-there';
  other: unknown;
};

type Dict = Record<string, unknown>;
type Keyed = Dict & { key: string };

const isDict = (value: unknown): value is Dict =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isKeyedList = (value: unknown): value is Keyed[] =>
  Array.isArray(value) &&
  value.every(item => isDict(item) && typeof item['key'] === 'string') &&
  new Set(value.map(item => item.key)).size === value.length;

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(item => typeof item === 'string');

/** Equal as settings: the order of an object's properties, and one that is undefined, are nothing */
function same(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, at) => same(item, b[at]));
  }
  if (isDict(a) && isDict(b)) {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(name =>
      same(a[name], b[name]),
    );
  }
  return false;
}

/** The properties that name a row or a note by its key */
const REFERENCES = new Set([
  'key',
  'noteKey',
  'itemKey',
  'splitBySignTo',
  'balanceSheetKey',
  'profitKey',
]);

/** The value with rows and notes renamed, wherever they are named */
function renameKeys(value: unknown, renamed: ReadonlyMap<string, string>): unknown {
  if (Array.isArray(value)) {
    return value.map(item => renameKeys(item, renamed));
  }
  if (!isDict(value)) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([name, item]) => {
      if (REFERENCES.has(name) && typeof item === 'string') {
        return [name, renamed.get(item) ?? item];
      }
      if (name === 'priorOverrides' && isDict(item)) {
        return [
          name,
          Object.fromEntries(
            Object.entries(item).map(([key, override]) => [renamed.get(key) ?? key, override]),
          ),
        ];
      }
      return [name, renameKeys(item, renamed)];
    }),
  );
}

/** The rows, note rows and notes of the settings by key */
function elementsByKey(value: unknown, found = new Map<string, unknown>()): Map<string, unknown> {
  if (Array.isArray(value)) {
    for (const item of value) {
      elementsByKey(item, found);
    }
  } else if (isDict(value)) {
    if (typeof value['key'] === 'string') {
      found.set(value['key'], value);
    }
    for (const item of Object.values(value)) {
      elementsByKey(item, found);
    }
  }
  return found;
}

/** The draft with a key of its own for each row or note that the other side added under the same one */
function separateAdded(
  base: StatementsSettings,
  mine: StatementsSettings,
  theirs: StatementsSettings,
): StatementsSettings {
  const taken = new Set([...namedKeys(base), ...namedKeys(mine), ...namedKeys(theirs)]);
  const known = namedKeys(base);
  // The terms of a sum carry the keys of other rows, not keys of their own
  const own = ({ statements, notes }: StatementsSettings): Map<string, unknown> =>
    elementsByKey([
      ...Object.values(statements).flatMap(rows =>
        rows.map(row => ('terms' in row ? { ...row, terms: undefined } : row)),
      ),
      ...notes,
    ]);
  const theirElements = own(theirs);
  const renamed = new Map<string, string>();
  for (const [key, element] of own(mine)) {
    if (!known.has(key) && theirElements.has(key) && !same(element, theirElements.get(key))) {
      const next = unusedKey(taken, key.replace(/\d+$/, ''));
      taken.add(next);
      renamed.set(key, next);
    }
  }
  return renamed.size > 0 ? (renameKeys(mine, renamed) as StatementsSettings) : mine;
}

/** A table is merged cell by cell only while all three have the same rows and columns */
function tableShape(value: Dict): string | null {
  const { columns, rows } = value;
  return Array.isArray(columns) && Array.isArray(rows) ? `${columns.length}x${rows.length}` : null;
}

/** Whether two objects are the same sort of thing, so that their fields can be merged */
function sameSort(a: Dict, b: Dict): boolean {
  return a['type'] === b['type'] && a['kind'] === b['kind'] && tableShape(a) === tableShape(b);
}

/**
 * Whether a list of blocks or table rows was put in another order. Such a list is not merged by
 * position: a cell the other side filled would land on another row.
 */
function movedRows(base: readonly unknown[], side: readonly unknown[]): boolean {
  return side.some(
    (item, at) =>
      typeof item === 'object' && !same(item, base[at]) && base.some(before => same(before, item)),
  );
}

/** What only one of the lists added is added, and what only one removed is removed */
function mergeStringSets(base: string[], mine: string[], theirs: string[]): string[] {
  return [
    ...mine.filter(item => theirs.includes(item) || !base.includes(item)),
    ...theirs.filter(item => !mine.includes(item) && !base.includes(item)),
  ];
}

class Merge {
  readonly conflicts: MergeConflict[] = [];

  value(base: unknown, mine: unknown, theirs: unknown, path: string[]): unknown {
    if (same(mine, theirs) || same(mine, base)) {
      return theirs;
    }
    if (same(theirs, base)) {
      return mine;
    }
    if (isKeyedList(mine) && isKeyedList(theirs) && (base === undefined || isKeyedList(base))) {
      return this.keyedList(base ?? [], mine, theirs, path);
    }
    if (isDict(mine) && isDict(theirs) && sameSort(mine, theirs)) {
      const from = isDict(base) && sameSort(base, mine) ? base : base === undefined ? {} : null;
      if (from) {
        return this.dict(from, mine, theirs, path);
      }
    }
    if (Array.isArray(base) && Array.isArray(mine) && Array.isArray(theirs)) {
      if (path.at(-1)?.endsWith('odeIds')) {
        return mergeStringSets(base as string[], mine as string[], theirs as string[]);
      }
      const inPlace = (side: unknown[]): boolean =>
        side.length === base.length && !movedRows(base, side);
      if (inPlace(mine) && inPlace(theirs)) {
        return base.map((item, at) =>
          this.value(item, mine[at], theirs[at], [...path, String(at + 1)]),
        );
      }
    }
    // An amount or a block that one side removed and the other edited: the edit stays
    if (mine === undefined && isDict(theirs)) {
      this.conflicts.push({ path, kind: 'removed-here', other: theirs });
      return theirs;
    }
    if (theirs === undefined && isDict(mine)) {
      this.conflicts.push({ path, kind: 'removed-there', other: undefined });
      return mine;
    }
    this.conflicts.push({ path, kind: 'both-changed', other: theirs });
    return mine;
  }

  private dict(base: Dict, mine: Dict, theirs: Dict, path: string[]): Dict {
    const merged: Dict = {};
    for (const name of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const value = this.value(base[name], mine[name], theirs[name], [...path, name]);
      if (value !== undefined) {
        merged[name] = value;
      }
    }
    return merged;
  }

  private keyedList(base: Keyed[], mine: Keyed[], theirs: Keyed[], path: string[]): Keyed[] {
    const byKey = (list: Keyed[]): Map<string, Keyed> =>
      new Map(list.map(item => [item.key, item]));
    const [inBase, inMine, inTheirs] = [byKey(base), byKey(mine), byKey(theirs)];
    const merged = new Map<string, Keyed>();
    for (const key of new Set([...inTheirs.keys(), ...inMine.keys()])) {
      const value = this.value(inBase.get(key), inMine.get(key), inTheirs.get(key), [...path, key]);
      if (value !== undefined) {
        merged.set(key, value as Keyed);
      }
    }
    // The order of the side that moved something; the draft's when both did. What only the other
    // side has goes after the one it follows there.
    const orderIn = (list: Keyed[]): string =>
      list
        .map(item => item.key)
        .filter(key => inBase.has(key) && inMine.has(key) && inTheirs.has(key))
        .join('\n');
    const [first, second] = orderIn(mine) === orderIn(base) ? [theirs, mine] : [mine, theirs];
    const order = first.map(item => item.key).filter(key => merged.has(key));
    let previous: string | undefined;
    for (const { key } of second) {
      if (merged.has(key) && !order.includes(key)) {
        order.splice(previous === undefined ? 0 : order.indexOf(previous) + 1, 0, key);
      }
      if (merged.has(key)) {
        previous = key;
      }
    }
    return order.map(key => merged.get(key)!);
  }
}

export function mergeSettings(
  base: StatementsSettings,
  draft: StatementsSettings,
  theirs: StatementsSettings,
): { merged: StatementsSettings; conflicts: MergeConflict[] } {
  const mine = separateAdded(base, draft, theirs);
  const merge = new Merge();
  const merged = merge.value(base, mine, theirs, []) as StatementsSettings;
  // "Reviewed" is said of a text: it does not carry over to one that nobody has read as it is now
  const read = [...mine.notes, ...theirs.notes].filter(note => note.reviewed);
  const notes = merged.notes.map(note =>
    note.reviewed &&
    !read.some(
      seen => seen.key === note.key && seen.title === note.title && same(seen.blocks, note.blocks),
    )
      ? { ...note, reviewed: false }
      : note,
  );
  return { merged: { ...merged, notes }, conflicts: merge.conflicts };
}

/** What a value of the settings says, for showing it to the person who keeps the other one */
export function settingText(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (isStringList(value)) {
    return value.join(' | ');
  }
  if (Array.isArray(value)) {
    return value.map(settingText).filter(Boolean).join('\n');
  }
  if (isDict(value)) {
    return Object.entries(value)
      .filter(
        ([name]) => !['type', 'kind', 'side', 'reviewed'].includes(name) && !REFERENCES.has(name),
      )
      .map(([, item]) => settingText(item))
      .filter(Boolean)
      .join('\n');
  }
  return String(value);
}
