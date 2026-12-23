import {
  BALANCE_SHEET_CODE_NAMES,
  PROFIT_LOSS_CODE_NAMES,
  SECTION_1_1,
  SECTION_1_2,
  SECTION_1_3,
  SECTION_1_4,
  SECTION_1_5,
  SECTION_1_6,
  SECTION_1_7,
  SECTION_1_8,
  SECTION_1_9,
  SECTION_1_10,
  SECTION_1_11,
  SECTION_1_12,
  SECTION_1_14,
  SECTION_1_15,
  SECTION_1_16,
  SECTION_1_21,
  SECTION_1_27,
  SECTION_1_28,
  SECTION_1_29,
  SECTION_1_30,
  SECTION_1_32,
  SECTION_1_33,
  SECTION_1_35,
  SECTION_1_36,
  SECTION_1_37,
  SECTION_1_38,
  SECTION_1_39,
  SECTION_1_40,
  SECTION_1_41,
  SECTION_1_43,
  SECTION_1_44,
  SECTION_1_45,
  SECTION_1_46,
  SECTION_1_48,
  SECTION_1_49,
  SECTION_1_50,
  SECTION_1_51,
  TAX_ADJUSTMENT_CODE_NAMES,
} from '@accounter/shaam6111-generator/code-names';
import { getIrsCodeName, isIrsSummaryCode } from '../../../../helpers/irs-codes.js';
import { t } from '../../../../i18n/index.js';
import type { ClassificationNode } from './types.js';

export const IRS_INVALID_NODE_ID = 'irs-invalid';
const SECTION_PL = 'irs-section:pl';
const SECTION_BS = 'irs-section:bs';
const SECTION_TAX = 'irs-section:tax';

/** The official section code lists of the profit and loss record (6666 has no node). */
export const PROFIT_LOSS_SECTIONS: ReadonlyArray<readonly number[]> = [
  SECTION_1_1,
  SECTION_1_2,
  SECTION_1_3,
  SECTION_1_4,
  SECTION_1_5,
  SECTION_1_6,
  SECTION_1_7,
  SECTION_1_8,
  SECTION_1_9,
  SECTION_1_10,
  SECTION_1_11,
  SECTION_1_12,
  SECTION_1_14,
  SECTION_1_15,
  SECTION_1_16,
];

/** The official section code lists of the balance sheet record. */
export const BALANCE_SHEET_SECTIONS: ReadonlyArray<readonly number[]> = [
  SECTION_1_21,
  SECTION_1_27,
  SECTION_1_28,
  SECTION_1_29,
  SECTION_1_30,
  SECTION_1_32,
  SECTION_1_33,
  SECTION_1_35,
  SECTION_1_36,
  SECTION_1_37,
  SECTION_1_38,
  SECTION_1_39,
  SECTION_1_40,
  SECTION_1_41,
  SECTION_1_43,
  SECTION_1_44,
  SECTION_1_45,
  SECTION_1_46,
  SECTION_1_48,
  SECTION_1_49,
  SECTION_1_50,
  SECTION_1_51,
];

export const PL_GROUPS = [
  1000, 1300, 2000, 2500, 3000, 3500, 5000, 5100, 5200, 5300, 5600, 5700, 5800,
];

/** Balance sheet group code -> parent group code (null: child of the section root). */
export const BS_GROUP_PARENTS = new Map<number, number | null>([
  [8888, null],
  [9999, null],
  [7000, 8888],
  [7100, 7000],
  [7200, 7000],
  [7300, 7000],
  [7400, 7000],
  [7600, 7000],
  [7700, 7000],
  [7800, 7000],
  [8000, 8888],
  [8200, 8888],
  [8300, 8888],
  [8400, 8888],
  [8500, 8888],
  [8600, 8888],
  [8700, 8888],
  [9000, 9999],
  [9100, 9000],
  [9200, 9000],
  [9400, 9000],
  [9500, 9000],
  [9600, 9999],
  [9700, 9999],
  [9800, 9999],
  [9900, 9999],
]);
// Groups that only hold other groups: codes go under them only when no leaf-level group fits.
export const BS_CONTAINERS = new Set([7000, 8888, 9000, 9999]);

type Draft = { node: ClassificationNode; sortKey: number };

function codeLabel(code: number): string {
  const name = getIrsCodeName(code);
  return name ? `${code} · ${name}` : String(code);
}

function largestAtMost(candidates: readonly number[], code: number): number | undefined {
  let best: number | undefined;
  for (const c of candidates) {
    if (c <= code && (best === undefined || c > best)) best = c;
  }
  return best;
}

/**
 * The group an assignable code belongs to: the leaf-level group code listed in the same official
 * section list as the code (the summary formulas of the 6111 computation sum exactly these lists).
 * Only when no section list holds both a group and the code (e.g. 3067-3190 or 3560-3690, whose
 * lists carry no group code of their own) is it the largest group code at or below the code.
 */
export function groupOfCode(
  code: number,
  groups: readonly number[],
  sections: ReadonlyArray<readonly number[]>,
): number | undefined {
  const groupSet = new Set(groups);
  for (const section of sections) {
    if (!section.includes(code)) continue;
    const group = section.find(c => groupSet.has(c));
    if (group !== undefined) return group;
  }
  return largestAtMost(groups, code);
}

function assignableCodes(names: Record<number, string>): number[] {
  return Object.keys(names)
    .map(Number)
    .filter(code => !isIrsSummaryCode(code))
    .sort((a, b) => a - b);
}

let cached: readonly ClassificationNode[] | null = null;
let cachedTargetIds: ReadonlySet<number> | null = null;

function build(): { nodes: ClassificationNode[]; targets: Set<number> } {
  const drafts: Draft[] = [];
  const targets = new Set<number>();
  const groupId = (code: number) => `irs-group:${code}`;

  const addGroup = (code: number, parentId: string) =>
    drafts.push({
      sortKey: code,
      node: {
        id: groupId(code),
        parentId,
        code,
        label: codeLabel(code),
        kind: 'group',
      },
    });
  const addTarget = (code: number, parentId: string) => {
    targets.add(code);
    drafts.push({
      sortKey: code,
      node: {
        id: `irs:${code}`,
        parentId,
        code,
        assignCode: code,
        label: codeLabel(code),
        kind: 'target',
      },
    });
  };

  // Profit & loss
  for (const g of PL_GROUPS) addGroup(g, SECTION_PL);
  for (const code of assignableCodes(PROFIT_LOSS_CODE_NAMES)) {
    const group = groupOfCode(code, PL_GROUPS, PROFIT_LOSS_SECTIONS);
    addTarget(code, group === undefined ? SECTION_PL : groupId(group));
  }

  // Balance sheet
  for (const [g, parent] of BS_GROUP_PARENTS) {
    addGroup(g, parent === null ? SECTION_BS : groupId(parent));
  }
  const leafGroups = [...BS_GROUP_PARENTS.keys()].filter(g => !BS_CONTAINERS.has(g));
  const containers = [...BS_CONTAINERS];
  for (const code of assignableCodes(BALANCE_SHEET_CODE_NAMES)) {
    const group =
      groupOfCode(code, leafGroups, BALANCE_SHEET_SECTIONS) ?? largestAtMost(containers, code);
    addTarget(code, group === undefined ? SECTION_BS : groupId(group));
  }

  // Tax adjustments
  for (const code of assignableCodes(TAX_ADJUSTMENT_CODE_NAMES)) addTarget(code, SECTION_TAX);

  // Order: parent before children, siblings ascending by code.
  const children = new Map<string, Draft[]>();
  for (const d of drafts) {
    const list = children.get(d.node.parentId!) ?? [];
    list.push(d);
    children.set(d.node.parentId!, list);
  }
  const roots: ClassificationNode[] = [
    { id: SECTION_PL, parentId: null, label: t('Profit & loss'), kind: 'section' },
    { id: SECTION_BS, parentId: null, label: t('Balance sheet'), kind: 'section' },
    {
      id: SECTION_TAX,
      parentId: null,
      label: t('Tax adjustments'),
      hint: t('Not used by the 6111 computation in Accounter'),
      kind: 'section',
    },
  ];
  const result: ClassificationNode[] = [
    { id: IRS_INVALID_NODE_ID, parentId: null, label: t('Invalid codes'), kind: 'invalid' },
  ];
  const emit = (parentId: string) => {
    const list = (children.get(parentId) ?? []).sort((a, b) => a.sortKey - b.sortKey);
    for (const d of list) {
      result.push(d.node);
      emit(d.node.id);
    }
  };
  for (const root of roots) {
    result.push(root);
    emit(root.id);
  }
  return { nodes: result, targets };
}

/** The static IRS code tree, built from the SHAAM 6111 code lists. */
export function buildIrsCodeTree(): readonly ClassificationNode[] {
  if (!cached) {
    const { nodes, targets } = build();
    cached = nodes;
    cachedTargetIds = targets;
  }
  return cached;
}

/** `irs:<code>` when the code is an assignable code in the tree, else null. */
export function irsNodeIdForCode(code: number): string | null {
  buildIrsCodeTree();
  return cachedTargetIds!.has(code) ? `irs:${code}` : null;
}
