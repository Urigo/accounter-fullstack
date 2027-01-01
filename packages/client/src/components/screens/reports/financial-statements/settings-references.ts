import { MOVEMENT_KEY_PREFIX, MOVEMENT_KEYS } from './settings-draft.js';
import {
  STATEMENT_KEYS,
  type StatementItemRow,
  type StatementKey,
  type StatementNote,
  type StatementNoteRow,
  type StatementRow,
  type StatementsSettings,
  type StatementSumRow,
} from './settings-types.js';

/** What a key of the settings names. Rows and notes are named apart: one of each may share a key. */
export type Element =
  | { sort: 'row'; key: string; statement: StatementKey; value: StatementRow }
  | {
      sort: 'row';
      key: string;
      statement: StatementKey;
      /** The item whose note table the row is in */
      parent: string;
      value: StatementNoteRow;
    }
  | { sort: 'note'; key: string; value: StatementNote };

/** The id of an element: its sort and its key */
export type ElementId = `${Element['sort']}:${string}`;
export const elementId = (sort: Element['sort'], key: string): ElementId => `${sort}:${key}`;

/** Every row, note row and note of the settings, in print order */
export function listElements({ statements, notes }: StatementsSettings): Element[] {
  return [
    ...STATEMENT_KEYS.flatMap(statement =>
      statements[statement].flatMap((value): Element[] => [
        { sort: 'row', key: value.key, statement, value },
        ...(value.kind === 'item' ? (value.noteRows ?? []) : []).map((noteRow): Element => ({
          sort: 'row',
          key: noteRow.key,
          statement,
          parent: value.key,
          value: noteRow,
        })),
      ]),
    ),
    ...notes.map((value): Element => ({ sort: 'note', key: value.key, value })),
  ];
}

/** The same by id; where a key is used twice, the first one */
export function elementsById(settings: StatementsSettings): Map<ElementId, Element> {
  const found = new Map<ElementId, Element>();
  for (const element of listElements(settings)) {
    const id = elementId(element.sort, element.key);
    if (!found.has(id)) {
      found.set(id, element);
    }
  }
  return found;
}

/**
 * Every place that names a row or a note, by what it names: `use` says where and how, so that two
 * versions of the settings can be compared for a use that only one of them has.
 */
export function listReferences(settings: StatementsSettings): { target: ElementId; use: string }[] {
  const found: { target: ElementId; use: string }[] = [];
  const add = (sort: Element['sort'], key: string | undefined, ...use: unknown[]): void => {
    if (key !== undefined) {
      found.push({ target: elementId(sort, key), use: JSON.stringify([key, ...use]) });
    }
  };
  for (const { sort, key, value } of listElements(settings)) {
    if (sort === 'note') {
      for (const [at, block] of value.blocks
        .filter(candidate => candidate.type === 'breakdown')
        .entries()) {
        add('row', block.itemKey, key, 'breakdown', at);
      }
    } else if ('terms' in value) {
      for (const term of value.terms) {
        add('row', term.key, key, 'term', term.sign);
      }
    } else if ('nodeIds' in value) {
      add('row', value.splitBySignTo, key, 'split', value.splitBy);
      add('note', 'noteKey' in value ? value.noteKey : undefined, key, 'note');
    }
  }
  add('row', settings.retainedEarnings?.balanceSheetKey, 'movement', 'balance');
  add('row', settings.retainedEarnings?.profitKey, 'movement', 'profit');
  for (const [key, { amount, remark }] of Object.entries(settings.priorOverrides ?? {})) {
    if (!key.startsWith(MOVEMENT_KEY_PREFIX)) {
      add('row', key, 'override', amount, remark);
    }
  }
  return found;
}

function repeated(keys: readonly string[]): string[] {
  return [...new Set(keys.filter((key, at) => keys.indexOf(key) !== at))];
}

/**
 * The problems between the rows and notes that a save refuses, each in the server's own sentence
 * (`crossReferenceErrors` in the server's `settings.helper.ts`), for telling the person before they
 * save. The server has the last word: it also checks what is typed into each field.
 */
export function referenceProblems(settings: StatementsSettings): string[] {
  const { statements, notes, retainedEarnings } = settings;
  const elements = listElements(settings);
  const problems = [
    ...repeated(elements.filter(({ sort }) => sort === 'row').map(({ key }) => key)).map(
      key =>
        `The key "${key}" is used by more than one row; every row and note row of the two statements needs a key of its own.`,
    ),
    ...repeated(notes.map(({ key }) => key)).map(
      key => `The key "${key}" is used by more than one note; every note needs a key of its own.`,
    ),
  ];
  // With a key used twice, what the other keys point at is not decided yet.
  if (problems.length > 0) {
    return problems;
  }
  const byId = elementsById(settings);
  const rowOf = (key: string) => {
    const element = byId.get(elementId('row', key));
    if (element?.sort !== 'row') {
      return undefined;
    }
    const parent = 'parent' in element ? byId.get(elementId('row', element.parent))?.value : null;
    const owner = (parent ?? element.value) as StatementRow;
    return {
      statement: element.statement,
      kind: parent ? 'noteRow' : owner.kind,
      side: 'side' in owner ? owner.side : null,
    };
  };

  const checkSplit = (
    statement: StatementKey,
    { key, splitBySignTo, splitBy }: StatementItemRow | StatementNoteRow,
  ): void => {
    if (splitBySignTo === undefined) {
      if (splitBy !== undefined) {
        problems.push(
          `The row "${key}" says how its balances of the other sign are decided (splitBy) and names no row to move them to (splitBySignTo).`,
        );
      }
      return;
    }
    const target = rowOf(splitBySignTo);
    if (
      splitBySignTo === key ||
      target?.statement !== statement ||
      (target.kind !== 'item' && target.kind !== 'noteRow')
    ) {
      problems.push(
        `The row "${key}" moves the balances of the other sign to "${splitBySignTo}", which is not another item or note row of the same statement.`,
      );
    } else if (target.side === rowOf(key)?.side) {
      problems.push(
        `The row "${key}" moves the balances of the other sign to "${splitBySignTo}", which is on the same side; the target must be a row of the other side.`,
      );
    }
  };

  const addsItselfUp = (start: StatementSumRow): boolean => {
    const seen = new Set<string>();
    const pending = start.terms.map(term => term.key);
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      if (next === start.key) {
        return true;
      }
      const row = byId.get(elementId('row', next))?.value;
      if (!seen.has(next) && row && 'terms' in row) {
        pending.push(...row.terms.map(term => term.key));
      }
      seen.add(next);
    }
    return false;
  };

  for (const statement of STATEMENT_KEYS) {
    for (const row of statements[statement]) {
      if (row.kind === 'item') {
        for (const split of [row, ...(row.noteRows ?? [])]) {
          checkSplit(statement, split);
        }
        if (row.noteKey !== undefined && !byId.has(elementId('note', row.noteKey))) {
          problems.push(
            `The item "${row.key}" points at the note "${row.noteKey}", which does not exist.`,
          );
        }
      } else if (row.kind !== 'heading') {
        for (const term of row.terms) {
          const target = rowOf(term.key);
          if (
            target?.statement !== statement ||
            target.kind === 'heading' ||
            target.kind === 'noteRow'
          ) {
            problems.push(
              `The row "${row.key}" adds up "${term.key}", which is not an item, a subtotal or a total of the same statement.`,
            );
          }
        }
        for (const key of repeated(row.terms.map(term => term.key))) {
          problems.push(`The row "${row.key}" adds up "${key}" more than once.`);
        }
        if (addsItselfUp(row)) {
          problems.push(
            `The row "${row.key}" adds itself up, directly or through the rows it adds up.`,
          );
        }
      }
    }
  }
  for (const { key, blocks } of notes) {
    for (const block of blocks) {
      if (block.type === 'breakdown' && rowOf(block.itemKey)?.kind !== 'item') {
        problems.push(
          `The note "${key}" breaks down "${block.itemKey}", which is not an item of the statements.`,
        );
      }
    }
  }
  if (retainedEarnings) {
    const balance = rowOf(retainedEarnings.balanceSheetKey);
    if (balance?.statement !== 'balanceSheet' || balance.kind !== 'item') {
      problems.push(
        `The retained earnings movement takes its balance from "${retainedEarnings.balanceSheetKey}", which is not an item of the balance sheet.`,
      );
    }
    const profit = rowOf(retainedEarnings.profitKey);
    if (
      profit?.statement !== 'profitAndLoss' ||
      profit.kind === 'heading' ||
      profit.kind === 'noteRow'
    ) {
      problems.push(
        `The retained earnings movement takes the year's result from "${retainedEarnings.profitKey}", which is not an item, a subtotal or a total of the profit and loss.`,
      );
    }
  }
  const movement = new Set(
    retainedEarnings ? MOVEMENT_KEYS.map(key => `${MOVEMENT_KEY_PREFIX}${key}`) : [],
  );
  for (const key of Object.keys(settings.priorOverrides ?? {})) {
    const target = rowOf(key);
    if ((!target || target.kind === 'heading') && !movement.has(key)) {
      problems.push(
        `The prior-year override "${key}" does not name an item, a note row, a subtotal or a total of the statements.`,
      );
    }
  }
  return problems;
}
