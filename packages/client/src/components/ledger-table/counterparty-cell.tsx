import { type ReactElement } from 'react';
import type { NamedFinancialEntityRef } from '@/router/routes.js';
import { FinancialEntityLink } from '../common/financial-entity-link.js';

type Props = {
  account?: NamedFinancialEntityRef | null;
  diffAccount?: NamedFinancialEntityRef | null;
};

export const CounterpartyCell = ({ account, diffAccount }: Props): ReactElement => {
  const isAccountDiff = diffAccount && diffAccount?.id !== account?.id;

  return (
    <div className="flex flex-col whitespace-normal">
      {(account || isAccountDiff) && (
        <>
          {account && (
            <FinancialEntityLink entity={account} className={isAccountDiff ? 'line-through' : ''} />
          )}
          {isAccountDiff && diffAccount && (
            <div className="border-2 border-yellow-500 rounded-md">
              <FinancialEntityLink entity={diffAccount} />
            </div>
          )}
        </>
      )}
    </div>
  );
};
