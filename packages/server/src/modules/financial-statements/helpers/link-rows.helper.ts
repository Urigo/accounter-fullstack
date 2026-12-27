import type { DynamicReportNodeType } from '../../reports/helpers/dynamic-report.helper.js';
import {
  STATEMENT_KEYS,
  type StatementItemRow,
  type StatementKey,
  type StatementNoteRow,
  type StatementsSettings,
} from './settings.helper.js';

/** The nodes of the template each statement is built from; a statement with no template is left out. */
export type StatementTemplates = Partial<
  Record<StatementKey, readonly DynamicReportNodeType[] | null>
>;

type Linkable = StatementItemRow | StatementNoteRow;

/** A label as it is compared: trimmed, with every run of white space as one space. */
const comparable = (text: string): string => text.trim().replace(/\s+/g, ' ');

function linkStatement(
  rows: StatementsSettings['statements'][StatementKey],
  nodes: readonly DynamicReportNodeType[],
): void {
  const headingsByLabel = new Map<string, string[]>();
  const parentOf = new Map<string, string>();
  for (const node of nodes) {
    parentOf.set(String(node.id), String(node.parent));
    if (node.droppable) {
      const label = comparable(node.data.hebrewText ?? node.text);
      headingsByLabel.set(label, [...(headingsByLabel.get(label) ?? []), String(node.id)]);
    }
  }
  const candidatesOf = (row: Linkable): string[] =>
    headingsByLabel.get(comparable(row.label)) ?? [];

  const isUnder = (nodeId: string, ancestors: ReadonlySet<string>): boolean => {
    const visited = new Set<string>();
    let current = parentOf.get(nodeId);
    while (current !== undefined && !visited.has(current)) {
      if (ancestors.has(current)) {
        return true;
      }
      visited.add(current);
      current = parentOf.get(current);
    }
    return false;
  };

  const items = rows.filter((row): row is StatementItemRow => row.kind === 'item');
  /** Nodes a row is linked to: no second row is linked to one. */
  const taken = new Set(
    items.flatMap(item => [
      ...item.nodeIds,
      ...(item.noteRows ?? []).flatMap(noteRow => noteRow.nodeIds),
    ]),
  );

  /**
   * Links each unlinked row to the one heading `match` finds for it. A heading that already has a
   * row, or that several rows of this round ask for, is given to none of them.
   */
  const link = (candidates: { row: Linkable; match: () => string[] }[]): void => {
    const proposals = candidates.flatMap(({ row, match }) => {
      if (row.nodeIds.length > 0) {
        return [];
      }
      const matches = match();
      return matches.length === 1 ? [{ row, nodeId: matches[0]! }] : [];
    });
    const asked = new Map<string, number>();
    for (const { nodeId } of proposals) {
      asked.set(nodeId, (asked.get(nodeId) ?? 0) + 1);
    }
    for (const { row, nodeId } of proposals) {
      if (!taken.has(nodeId) && asked.get(nodeId) === 1) {
        row.nodeIds = [nodeId];
      }
    }
    for (const { row } of proposals) {
      row.nodeIds.forEach(nodeId => taken.add(nodeId));
    }
  };

  const noteRows = items.flatMap(item =>
    (item.noteRows ?? []).map(noteRow => ({ item, row: noteRow })),
  );

  link(items.map(item => ({ row: item, match: () => candidatesOf(item) })));
  // A note row first looks under the headings of its own item: the same name often appears under
  // several items ("depreciation" under two kinds of expenses).
  link(
    noteRows.map(({ item, row }) => ({
      row,
      match: () => {
        const ancestors = new Set(item.nodeIds);
        return candidatesOf(row).filter(nodeId => isUnder(nodeId, ancestors));
      },
    })),
  );
  link(noteRows.map(({ row }) => ({ row, match: () => candidatesOf(row) })));
}

/**
 * Links the items and note rows that have no template nodes yet to the template heading of the
 * same name: the heading (a droppable node) whose Hebrew text, or else its text, equals the row's
 * label once both are trimmed and their white space collapsed. A row is linked only when exactly
 * one heading of its statement's template matches; when several do, a note row takes the one under
 * a heading its item is linked to, if that leaves exactly one. A heading is given to one row at
 * most, and rows that already have links are never touched.
 *
 * Returns new settings; the given ones are not changed.
 */
export function linkRowsToTemplate(
  settings: StatementsSettings,
  templates: StatementTemplates,
): StatementsSettings {
  const linked = structuredClone(settings);
  for (const statement of STATEMENT_KEYS) {
    const nodes = templates[statement];
    if (nodes) {
      linkStatement(linked.statements[statement], nodes);
    }
  }
  return linked;
}
