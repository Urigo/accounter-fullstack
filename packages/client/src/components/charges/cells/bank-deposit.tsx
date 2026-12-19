import { type ReactElement } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/router/routes.js';
import { t } from '../../../i18n/index.js';
import { Tooltip } from '../../common/index.js';
import { Indicator } from '../../ui/indicator.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment ChargesTableBankDepositFields on Charge {
    id
    ... on BankDepositCharge {
      deposit {
        id
        name
      }
    }
  }
`;

export type BankDepositProps = {
  /** The deposit the charge is assigned to; absent while it is not assigned to one yet. */
  deposit?: {
    id: string;
    name: string;
  };
};

/**
 * A bank deposit charge's deposit, as a line under the tax category. A charge that is not assigned
 * to a deposit yet shows a warning instead: its ledger cannot follow the deposit until it is.
 */
export const BankDeposit = ({ deposit }: BankDepositProps): ReactElement => {
  if (deposit) {
    return (
      <span className="text-xs text-muted-foreground">
        {t('Deposit:')}{' '}
        <Link
          to={ROUTES.BANK_DEPOSITS.ALL}
          target="_blank"
          rel="noreferrer"
          onClick={event => event.stopPropagation()}
          className="inline-flex items-center font-semibold"
        >
          {deposit.name}
        </Link>
      </span>
    );
  }

  return (
    <Tooltip
      asChild
      content={t(
        'This deposit charge is not assigned to a bank deposit yet. Expand the charge to assign it to one, or to create a new deposit.',
      )}
    >
      <span className="w-fit">
        <Indicator inline size={8} color="red">
          <span
            role="status"
            className="inline-flex items-center gap-1 rounded-md border border-orange-200 bg-orange-50 px-1.5 py-0.5 text-xs font-medium text-orange-800"
          >
            <TriangleAlert className="size-3.5" aria-hidden />
            {t('No deposit assigned')}
          </span>
        </Indicator>
      </span>
    </Tooltip>
  );
};
