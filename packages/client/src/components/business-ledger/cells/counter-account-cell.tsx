import { type ReactElement } from 'react';
import type { FinancialEntityRef } from '@/router/routes.js';
import { FinancialEntityLink } from '../../common/financial-entity-link.js';

type Props = {
  counterAccount?: (FinancialEntityRef & { name: string }) | null;
};

export const CounterAccountCell = ({ counterAccount }: Props): ReactElement => {
  if (!counterAccount) {
    return <span className="text-sm text-gray-400">—</span>;
  }

  return <FinancialEntityLink entity={counterAccount} className="whitespace-nowrap text-sm" />;
};
