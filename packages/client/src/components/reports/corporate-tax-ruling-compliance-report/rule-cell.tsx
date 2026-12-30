import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import type { RuleCell_rule$key } from '../../../relay/__generated__/RuleCell_rule.graphql.js';
import { TableCell } from '../../ui/table.js';

const ruleFragment = graphql`
  fragment RuleCell_rule on CorporateTaxRule {
    id
    rule
    percentage {
      formatted
    }
    isCompliant
  }
`;

type Props = {
  originalRuleData: RuleCell_rule$key;
  diffRuleData?: RuleCell_rule$key;
};

export const RuleCell = ({ originalRuleData, diffRuleData }: Props): ReactElement => {
  const originalRule = useFragment(ruleFragment, originalRuleData);
  const diffRule = useFragment(ruleFragment, diffRuleData);
  const isDiff =
    diffRule?.isCompliant !== originalRule.isCompliant ||
    diffRule?.percentage.formatted !== originalRule.percentage.formatted;

  if (!diffRule || !isDiff) {
    return (
      <TableCell className={originalRule.isCompliant ? 'text-green-500' : 'text-red-500'}>
        <bdi dir="ltr">{originalRule.percentage.formatted}</bdi>
      </TableCell>
    );
  }

  return (
    <TableCell className={originalRule.isCompliant ? 'text-green-500' : 'text-red-500'}>
      <div className="flex flex-col">
        <p
          className={'line-through '.concat(
            originalRule.isCompliant ? 'text-green-500' : 'text-red-500',
          )}
        >
          <bdi dir="ltr">{originalRule.percentage.formatted}</bdi>
        </p>
        {diffRule && (
          <div
            className={'border-2 border-yellow-500 rounded-md '.concat(
              diffRule.isCompliant ? 'text-green-500' : 'text-red-500',
            )}
          >
            <bdi dir="ltr">{diffRule.percentage.formatted}</bdi>
          </div>
        )}
      </div>
    </TableCell>
  );
};
