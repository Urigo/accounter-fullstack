import { useMemo } from 'react';
import { graphql } from 'react-relay';
import { readInlineData } from 'relay-runtime';
import type { StatementTemplates_report$key } from '../../../../relay/__generated__/StatementTemplates_report.graphql.js';
import type { StatementTemplatesQuery } from '../../../../relay/__generated__/StatementTemplatesQuery.graphql.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import type { StatementTemplateNodes, TemplateNode } from './settings-types.js';

const statementTemplatesQuery = graphql`
  query StatementTemplatesQuery(
    $balanceSheet: String!
    $profitAndLoss: String!
    $withBalanceSheet: Boolean!
    $withProfitAndLoss: Boolean!
  ) {
    balanceSheet: dynamicReport(name: $balanceSheet) @include(if: $withBalanceSheet) {
      id
      ...StatementTemplates_report
    }
    profitAndLoss: dynamicReport(name: $profitAndLoss) @include(if: $withProfitAndLoss) {
      id
      ...StatementTemplates_report
    }
  }
`;

const reportFragment = graphql`
  fragment StatementTemplates_report on DynamicReportInfo @inline {
    name
    template {
      id
      parent
      text
      droppable
      data {
        hebrewText
        oppositeSide {
          branchId
        }
      }
    }
  }
`;

/** The nodes of a dynamic report template, each with the label the statements match and show. */
export function templateNodesOf(report: StatementTemplates_report$key): TemplateNode[] {
  return readInlineData(reportFragment, report).template.map(node => {
    const label = node.data.hebrewText?.trim() || node.text;
    return {
      id: node.id,
      parent: node.parent,
      label,
      ...(node.text === label ? {} : { name: node.text }),
      isHeading: node.droppable,
      ...(node.droppable && node.data.oppositeSide
        ? { sendsTo: node.data.oppositeSide.branchId }
        : {}),
    };
  });
}

type StatementTemplates = {
  nodes: StatementTemplateNodes;
  fetching: boolean;
  error?: Error;
};

/**
 * The nodes of the dynamic report templates a year's statements are built from, by the names the
 * settings query reports. A statement with no template has no nodes, and nothing is asked when
 * neither has one.
 */
export function useStatementTemplates(names: {
  balanceSheet: string | null;
  profitAndLoss: string | null;
}): StatementTemplates {
  const [{ data, fetching, error }] = useSectionQuery<StatementTemplatesQuery>(
    statementTemplatesQuery,
    {
      balanceSheet: names.balanceSheet ?? '',
      profitAndLoss: names.profitAndLoss ?? '',
      withBalanceSheet: !!names.balanceSheet,
      withProfitAndLoss: !!names.profitAndLoss,
    },
    { pause: !names.balanceSheet && !names.profitAndLoss, quiet: true },
  );
  const nodes = useMemo<StatementTemplateNodes>(
    () => ({
      balanceSheet:
        names.balanceSheet && data?.balanceSheet ? templateNodesOf(data.balanceSheet) : null,
      profitAndLoss:
        names.profitAndLoss && data?.profitAndLoss ? templateNodesOf(data.profitAndLoss) : null,
    }),
    [data, names.balanceSheet, names.profitAndLoss],
  );
  return { nodes, fetching, error };
}
