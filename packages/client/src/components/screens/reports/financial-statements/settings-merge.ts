import { namedKeys, unusedKey } from './settings-draft.js';
import {
  elementsById,
  listReferences,
  type Element,
  type ElementId,
} from './settings-references.js';
import {
  STATEMENT_KEYS,
  type StatementItemRow,
  type StatementNoteRow,
  type StatementsSettings,
} from './settings-types.js';

/**
 * Brings the settings someone else saved into a draft of the same year, so neither person's work
 * is dropped. Both started from `base`, the settings the draft was read from:
 *
 * - What only one side changed is taken from that side, down to a single field of a row, a cell of
 *   a table or a paragraph of a note.
 * - Where both changed the same field, the draft's value stays and the other one is reported, for
 *   the person to compare: nothing disappears without being shown.
 * - What one side removed and the other edited stays, as edited, and is reported. So does a row or
 *   a note that the other side has since put to use, such as a new term of a total: the settings
 *   would otherwise name something that is gone, and could not be saved.
 * - The blocks of a note have no keys: they are matched by what they say, then by their place, so a
 *   paragraph that one side added stays beside one that the other edited.
 * - Rows and notes are matched by their keys. Two that were added under one key are two: the
 *   draft's gets a key of its own.
 */
export type MergeConflict = {
  /** Where it is, from the top of the settings: property names, and the keys of rows and notes */
  path: string[];
  /**
   * `both-changed`: the draft's value stayed, `other` is what the other person saved.
   * `removed-here` / `removed-there`: one side removed it and the other edited it, so it stayed.
   * `used-there` / `used-here`: the same, where the other side did not edit it but now uses it.
   */
  kind: 'both-changed' | 'removed-here' | 'removed-there' | 'used-here' | 'used-there';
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

/**
 * The draft with a key of its own for each row or note that the other side added under the same one.
 * A row in another place, or with other terms, is another row; the note rows of an item that gets a
 * new key get one too.
 */
function separateAdded(
  base: StatementsSettings,
  mine: StatementsSettings,
  theirs: StatementsSettings,
): StatementsSettings {
  const known = namedKeys(base);
  const taken = new Set([...known, ...namedKeys(mine), ...namedKeys(theirs)]);
  const theirElements = elementsById(theirs);
  const renamed = new Map<string, string>();
  for (const [id, element] of elementsById(mine)) {
    const { key } = element;
    const other = theirElements.get(id);
    const inRenamed = 'parent' in element && renamed.has(element.parent);
    if (!known.has(key) && other && (inRenamed || !same(element, other)) && !renamed.has(key)) {
      const next = unusedKey(taken, key.replace(/\d+$/, ''));
      taken.add(next);
      renamed.set(key, next);
    }
  }
  return renamed.size > 0 ? (renameKeys(mine, renamed) as StatementsSettings) : mine;
}

/** The list with an entry of `base` put back after the one it followed there */
function putBack<T extends { key: string }>(
  list: readonly T[],
  base: readonly T[],
  key: string,
): T[] {
  const at = base.findIndex(entry => entry.key === key);
  const before = base
    .slice(0, at)
    .findLast(entry => list.some(({ key: other }) => other === entry.key));
  const next = before ? list.findIndex(entry => entry.key === before.key) + 1 : 0;
  return list.toSpliced(next, 0, base[at]!);
}

/**
 * One side's settings with a row or a note it removed put back as it was, and with it what the
 * removal took along: its place in the sums, the links to it and its prior-year amount.
 */
function undoRemoval(
  side: StatementsSettings,
  base: StatementsSettings,
  removed: Element,
): StatementsSettings {
  const { key } = removed;
  if (removed.sort === 'note') {
    const statements = { ...side.statements };
    for (const statement of STATEMENT_KEYS) {
      statements[statement] = statements[statement].map(row => {
        const before = base.statements[statement].find(other => other.key === row.key);
        return row.kind === 'item' &&
          row.noteKey === undefined &&
          before?.kind === 'item' &&
          before.noteKey === key
          ? { ...row, noteKey: key }
          : row;
      });
    }
    return { ...side, statements, notes: putBack(side.notes, base.notes, key) };
  }
  const { statement } = removed;
  const baseRows = base.statements[statement];
  const baseElements = elementsById(base);
  const resplit = <T extends StatementItemRow | StatementNoteRow>(row: T): T => {
    const before = baseElements.get(`row:${row.key}`)?.value;
    return row.splitBySignTo === undefined &&
      before &&
      'splitBySignTo' in before &&
      before.splitBySignTo === key
      ? { ...row, splitBySignTo: key, ...(before.splitBy && { splitBy: before.splitBy }) }
      : row;
  };
  const rows =
    'parent' in removed
      ? side.statements[statement].map(row => {
          const before = baseRows.find(other => other.key === row.key);
          return row.kind === 'item' && row.key === removed.parent && before?.kind === 'item'
            ? { ...row, noteRows: putBack(row.noteRows ?? [], before.noteRows ?? [], key) }
            : row;
        })
      : putBack(side.statements[statement], baseRows, key);
  const linked = rows.map(row => {
    if (row.kind === 'item') {
      return resplit(row.noteRows ? { ...row, noteRows: row.noteRows.map(resplit) } : row);
    }
    const before = baseRows.find(other => other.key === row.key);
    return 'terms' in row &&
      before &&
      'terms' in before &&
      before.terms.some(term => term.key === key) &&
      !row.terms.some(term => term.key === key)
      ? { ...row, terms: putBack(row.terms, before.terms, key) }
      : row;
  });
  const override = base.priorOverrides[key];
  return {
    ...side,
    statements: { ...side.statements, [statement]: linked },
    priorOverrides:
      override && !(key in side.priorOverrides)
        ? { ...side.priorOverrides, [key]: override }
        : side.priorOverrides,
  };
}

/** Where a row or a note is, from the top of the settings */
function pathOf(element: Element): string[] {
  if (element.sort === 'note') {
    return ['notes', element.key];
  }
  return [
    'statements',
    element.statement,
    ...('parent' in element ? [element.parent, 'noteRows'] : []),
    element.key,
  ];
}

/** Both sides without the removals that the other side's changes do not allow, which are reported */
function keepWhatIsUsed(
  base: StatementsSettings,
  draft: StatementsSettings,
  saved: StatementsSettings,
): { mine: StatementsSettings; theirs: StatementsSettings; conflicts: MergeConflict[] } {
  const conflicts: MergeConflict[] = [];
  const baseElements = elementsById(base);
  const baseUses = new Set(listReferences(base).map(({ use }) => use));
  /** The first element that `side` removed and `other` edited or put to use; none when done */
  const next = (
    side: StatementsSettings,
    other: StatementsSettings,
    restored: ReadonlySet<ElementId>,
  ): { element: Element; edited: Element | null } | null => {
    const [inSide, inOther] = [elementsById(side), elementsById(other)];
    const used = new Set(
      listReferences(other)
        .filter(({ use }) => !baseUses.has(use))
        .map(({ target }) => target),
    );
    // What was put back names what it named before
    for (const { target } of listReferences(side)) {
      if (restored.size > 0 && !inSide.has(target)) {
        used.add(target);
      }
    }
    for (const [id, element] of baseElements) {
      if (!inSide.has(id) && !restored.has(id)) {
        const there = inOther.get(id);
        const edited = there && !same(there.value, element.value) ? there : null;
        if (edited || used.has(id)) {
          // A note row whose item is gone too comes back with its item
          const item =
            'parent' in element && !inSide.has(`row:${element.parent}`)
              ? baseElements.get(`row:${element.parent}`)
              : undefined;
          return item ? { element: item, edited: null } : { element, edited };
        }
      }
    }
    return null;
  };
  let [mine, theirs] = [draft, saved];
  const restoredMine = new Set<ElementId>();
  const restoredTheirs = new Set<ElementId>();
  // Each round puts back another element of the base, so it ends
  for (;;) {
    const here = next(mine, theirs, restoredMine);
    const found = here ?? next(theirs, mine, restoredTheirs);
    if (!found) {
      return { mine, theirs, conflicts };
    }
    const { element, edited } = found;
    if (here) {
      mine = undoRemoval(mine, base, element);
      restoredMine.add(`${element.sort}:${element.key}`);
    } else {
      theirs = undoRemoval(theirs, base, element);
      restoredTheirs.add(`${element.sort}:${element.key}`);
    }
    conflicts.push({
      path: pathOf(element),
      kind: here
        ? edited
          ? 'removed-here'
          : 'used-there'
        : edited
          ? 'removed-there'
          : 'used-here',
      other: here && edited ? edited.value : undefined,
    });
  }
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

/** The lists of objects without keys, whose entries are matched by what they say */
const UNKEYED_LISTS = new Set(['blocks', 'signatories']);

/** How much of the words of two entries is the same: 0 for nothing, 1 for all */
function likeness(a: unknown, b: unknown): number {
  const words = (value: unknown): string[] => JSON.stringify(value).split(/[\s",[\]{}:]+/);
  const [first, second] = [words(a), words(b)];
  const shared = first.filter(word => second.includes(word)).length;
  return shared / Math.max(first.length, second.length);
}

/** Which entry of the base each entry of a side is, by place in the base; null for one it added */
function matchEntries(base: readonly Dict[], side: readonly Dict[]): (number | null)[] {
  const free = new Set(base.keys());
  const matched = side.map(entry => {
    const at = [...free].find(candidate => same(base[candidate], entry)) ?? null;
    if (at !== null) {
      free.delete(at);
    }
    return at;
  });
  const left = [...matched.keys()].filter(at => matched[at] === null);
  // As many as there were: edited in their places. Else an entry was added or removed too, and
  // only one that still says much the same is taken for an edit.
  const inPlace = left.length === free.size;
  const places = [...free];
  for (const [order, at] of left.entries()) {
    const candidates = (inPlace ? [places[order]!] : [...free])
      .filter(candidate => base[candidate]!['type'] === side[at]!['type'])
      .map(candidate => ({ candidate, like: likeness(base[candidate], side[at]) }))
      .filter(({ like }) => inPlace || like >= 0.5)
      .toSorted((a, b) => b.like - a.like);
    if (candidates[0]) {
      matched[at] = candidates[0].candidate;
      free.delete(candidates[0].candidate);
    }
  }
  return matched;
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
      if (UNKEYED_LISTS.has(path.at(-1) ?? '')) {
        return this.unkeyedList(base as Dict[], mine as Dict[], theirs as Dict[], path);
      }
      if (path.at(-1)?.endsWith('odeIds')) {
        return mergeStringSets(base as string[], mine as string[], theirs as string[]);
      }
      const inPlace = (side: unknown[]): boolean =>
        side.length === base.length && !movedRows(base, side);
      // The first cell of a table row says what the row is. An amount one side typed is not put
      // beside a name the other side gave the row.
      const renamedRow = path.at(-2) === 'rows' && !same(mine[0], theirs[0]);
      // The spans of header groups add up only together
      const whole = path.at(-1) === 'headerGroups';
      if (inPlace(mine) && inPlace(theirs) && !renamedRow && !whole) {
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

  private keyedList(base: Keyed[], mine: Keyed[], theirs: Keyed[], path: string[]): unknown[] {
    const byKey = (list: Keyed[]): Map<string, unknown> =>
      new Map(list.map(item => [item.key, item]));
    return this.entries(byKey(base), byKey(mine), byKey(theirs), path);
  }

  private unkeyedList(base: Dict[], mine: Dict[], theirs: Dict[], path: string[]): unknown[] {
    // An entry of the base is known by its place there, and one that was added by its side's
    const named = (side: Dict[], added: (entry: Dict, at: number) => string) => {
      const matched = matchEntries(base, side);
      return new Map<string, unknown>(
        side.map((entry, at) => {
          const place = matched[at] ?? null;
          return [place === null ? added(entry, at) : String(place + 1), entry];
        }),
      );
    };
    const inTheirs = named(theirs, (_entry, at) => `theirs ${at + 1}`);
    // One that both added is one
    const free = new Set([...inTheirs.keys()].filter(name => name.startsWith('theirs')));
    const inMine = named(mine, (entry, at) => {
      const name = [...free].find(candidate => same(inTheirs.get(candidate), entry));
      free.delete(name ?? '');
      return name ?? `mine ${at + 1}`;
    });
    const inBase = new Map<string, unknown>(base.map((entry, at) => [String(at + 1), entry]));
    return this.entries(inBase, inMine, inTheirs, path);
  }

  private entries(
    base: ReadonlyMap<string, unknown>,
    mine: ReadonlyMap<string, unknown>,
    theirs: ReadonlyMap<string, unknown>,
    path: string[],
  ): unknown[] {
    const merged = new Map<string, unknown>();
    for (const key of new Set([...theirs.keys(), ...mine.keys()])) {
      const value = this.value(base.get(key), mine.get(key), theirs.get(key), [...path, key]);
      if (value !== undefined) {
        merged.set(key, value);
      }
    }
    // The order of the side that moved something; the draft's when both did. What only the other
    // side has goes after the one it follows there.
    const orderIn = (side: ReadonlyMap<string, unknown>): string =>
      [...side.keys()].filter(key => base.has(key) && mine.has(key) && theirs.has(key)).join('\n');
    const [first, second] = orderIn(mine) === orderIn(base) ? [theirs, mine] : [mine, theirs];
    const order = [...first.keys()].filter(key => merged.has(key));
    let previous: string | undefined;
    for (const key of second.keys()) {
      if (merged.has(key)) {
        if (!order.includes(key)) {
          order.splice(previous === undefined ? 0 : order.indexOf(previous) + 1, 0, key);
        }
        previous = key;
      }
    }
    return order.map(key => merged.get(key));
  }
}

/**
 * A row without `splitBy` when it sends its balances nowhere: one side ended the split and the
 * other changed how it is decided. It says nothing alone, and a save refuses it.
 */
function withoutLoneSplit<T extends StatementItemRow | StatementNoteRow>(row: T): T {
  if (row.splitBySignTo !== undefined || row.splitBy === undefined) {
    return row;
  }
  const { splitBy: _splitBy, ...rest } = row;
  return rest as T;
}

export function mergeSettings(
  base: StatementsSettings,
  draft: StatementsSettings,
  saved: StatementsSettings,
): { merged: StatementsSettings; conflicts: MergeConflict[] } {
  const kept = keepWhatIsUsed(base, separateAdded(base, draft, saved), saved);
  const { mine, theirs } = kept;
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
  const statements = { ...merged.statements };
  for (const statement of STATEMENT_KEYS) {
    statements[statement] = statements[statement].map(row =>
      row.kind === 'item'
        ? withoutLoneSplit(
            row.noteRows ? { ...row, noteRows: row.noteRows.map(withoutLoneSplit) } : row,
          )
        : row,
    );
  }
  return {
    merged: { ...merged, statements, notes },
    conflicts: [...kept.conflicts, ...merge.conflicts],
  };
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
