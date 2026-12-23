import { type ReactElement } from 'react';
import type { NamedFinancialEntityRef } from '@/router/routes.js';
import { t } from '../../i18n/index.js';
import { FinancialEntityLink } from '../common/financial-entity-link.js';

type Props = {
  account?: NamedFinancialEntityRef | null;
  /**
   * Whether the row has a proposed replacement at all. Without it, an empty `diffAccount` cannot
   * tell "no proposal" from "the proposal removes this account".
   */
  hasDiff?: boolean;
  diffAccount?: NamedFinancialEntityRef | null;
};

export const CounterpartyCell = ({ account, hasDiff, diffAccount }: Props): ReactElement => {
  const isAccountDiff = !!hasDiff && (diffAccount?.id ?? null) !== (account?.id ?? null);
  const isAccountRemoved = isAccountDiff && !diffAccount;

  return (
    <div className="flex flex-col whitespace-normal">
      {account && (
        <FinancialEntityLink entity={account} className={isAccountDiff ? 'line-through' : ''} />
      )}
      {isAccountDiff && diffAccount && (
        <div className="border-2 border-yellow-500 rounded-md">
          <FinancialEntityLink entity={diffAccount} />
        </div>
      )}
      {isAccountRemoved && (
        <div className="border-2 border-yellow-500 rounded-md italic text-muted-foreground">
          {t('Removed')}
        </div>
      )}
    </div>
  );
};
