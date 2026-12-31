import type { DynamicReportQuery$data } from '../../../../relay/__generated__/DynamicReportQuery.graphql.js';
import type { FinancialEntityTypename } from '../../../../router/routes.js';
import type { CustomData, FlatNode, OppositeSide } from './types.js';

export const REPORT_ROOT = 'report';

const BRANCH_NODE_TYPES = ['sort-code-branch', 'synthetic-branch'] as const;
type BranchNodeType = (typeof BRANCH_NODE_TYPES)[number];

function asBranchNodeType(t: string): BranchNodeType {
  return (BRANCH_NODE_TYPES as readonly string[]).includes(t)
    ? (t as BranchNodeType)
    : 'synthetic-branch';
}

type TemplateNode = {
  id: string | number;
  parent: string | number;
  text: string;
  droppable: boolean;
  data: {
    nodeType: string;
    isOpen: boolean;
    hebrewText?: string | null;
    sortCode?: number | null;
    oppositeSide?: { side: string; branchId: string } | null;
  };
};

/** The persisted rule of a branch, or undefined for none or a malformed one. */
export function readOppositeSide(
  raw: { side: string; branchId: string | number } | null | undefined,
): OppositeSide | undefined {
  if (!raw || (raw.side !== 'debit' && raw.side !== 'credit')) return undefined;
  return { side: raw.side, branchId: String(raw.branchId) };
}

type BusinessSum = Extract<
  NonNullable<DynamicReportQuery$data['businessTransactionsSumFromLedgerRecords']>,
  { __typename?: 'BusinessTransactionsSumFromLedgerRecordsSuccessfulResult' }
>['businessTransactionsSum'][number];

export function buildReportTree(
  templateNodes: readonly TemplateNode[],
  businessSums: readonly BusinessSum[],
): { reportTree: FlatNode<CustomData>[]; placedEntityIds: Set<string> } {
  const sumById = new Map<string, BusinessSum>();
  for (const b of businessSums) {
    sumById.set(b.business.id, b);
  }

  const reportTree: FlatNode<CustomData>[] = [];
  const placedEntityIds = new Set<string>();

  for (const node of templateNodes) {
    const parent = node.parent === 0 || node.parent === '0' ? REPORT_ROOT : String(node.parent);
    const id = String(node.id);

    if (node.droppable) {
      // Branch node — validate nodeType is a branch type (never 'financial-entity')
      const data: CustomData = {
        nodeType: asBranchNodeType(node.data.nodeType),
        isOpen: node.data.isOpen,
        ...(node.data.hebrewText == null ? {} : { hebrewText: node.data.hebrewText }),
        ...(node.data.sortCode == null ? {} : { sortCode: node.data.sortCode }),
      };
      const oppositeSide = readOppositeSide(node.data.oppositeSide);
      if (oppositeSide) data.oppositeSide = oppositeSide;

      if (node.data.nodeType === 'sort-code-branch' && typeof node.id === 'number') {
        data.sortCode = node.id;
      }

      reportTree.push({ id, parent, text: node.text, droppable: true, data });
    } else {
      // Entity leaf — hydrate from businessSums. An entity with no ledger activity in the period
      // has no sum, but dropping it here would delete it from the template on the next save
      // (serializeReportTree walks this tree), so keep it hidden instead: same rendering as before,
      // no data loss. It stays out of placedEntityIds — with no sum it is absent from the bank
      // tree's input anyway, so it can neither be listed there nor double-counted.
      const bizSum = sumById.get(id);
      if (!bizSum) {
        reportTree.push({
          id,
          parent,
          text: node.text,
          droppable: false,
          data: {
            nodeType: 'financial-entity',
            isOpen: node.data.isOpen,
            value: 0,
            isHidden: true,
            ...(node.data.hebrewText == null ? {} : { hebrewText: node.data.hebrewText }),
          },
        });
        continue;
      }

      placedEntityIds.add(id);
      reportTree.push({
        id,
        parent,
        text: bizSum.business.name,
        droppable: false,
        data: {
          nodeType: 'financial-entity',
          isOpen: node.data.isOpen,
          value: bizSum.total.raw * -1,
          fingerprint: bizSum.ledgerFingerprint,
          entityTypename: bizSum.business.__typename as FinancialEntityTypename,
          ...(node.data.hebrewText == null ? {} : { hebrewText: node.data.hebrewText }),
        },
      });
    }
  }

  return { reportTree, placedEntityIds };
}
