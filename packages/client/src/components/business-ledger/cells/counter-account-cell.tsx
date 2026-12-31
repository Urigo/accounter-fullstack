import { type ReactElement } from 'react';
import type { NamedFinancialEntityRef } from '@/router/routes.js';
import { FinancialEntityLink } from '../../common/financial-entity-link.js';

type Props = {
  counterAccount?: NamedFinancialEntityRef | null;
};

export const CounterAccountCell = ({ counterAccount }: Props): ReactElement => {
  if (!counterAccount) {
    return <span className="text-sm text-gray-400">—</span>;
  }

  return <FinancialEntityLink entity={counterAccount} className="whitespace-nowrap text-sm" />;
};
