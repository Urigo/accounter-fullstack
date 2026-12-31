import { type ReactElement } from 'react';
import { format } from 'date-fns';
import { TableMiscExpensesFieldsFragmentDoc } from '../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../gql/index.js';
import { t } from '../../../i18n/index.js';
import { DeleteMiscExpenseButton } from '../../common/buttons/delete-misc-expense-button.js';
import { EditMiscExpenseModal } from '../../common/index.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment TableMiscExpensesFields on Charge {
    id
    miscExpenses {
      id
      amount {
        formatted
      }
      description
      invoiceDate
      valueDate
      creditor {
        id
        name
      }
      debtor {
        id
        name
      }
      chargeId
      ...EditMiscExpenseFields
    }
  }
`;

type Props = {
  miscExpensesData: FragmentType<typeof TableMiscExpensesFieldsFragmentDoc>;
  onChange: () => void;
};

export const ChargeMiscExpensesTable = ({ miscExpensesData, onChange }: Props): ReactElement => {
  const charge = getFragmentData(TableMiscExpensesFieldsFragmentDoc, miscExpensesData);

  const { miscExpenses } = charge;
  return (
    <table className="w-full h-full">
      <thead>
        <tr>
          <th>{t('Creditor')}</th>
          <th>{t('Debtor')}</th>
          <th>{t('Amount')}</th>
          <th>{t('Invoice Date')}</th>
          <th>{t('Value Date')}</th>
          <th>{t('Description')}</th>
          <th>{t('Actions')}</th>
        </tr>
      </thead>
      <tbody>
        {miscExpenses?.map(expense => (
          <tr key={expense?.id}>
            <td>
              <div>{expense.creditor?.name}</div>
            </td>
            <td>
              <div>{expense.debtor?.name}</div>
            </td>
            <td>
              <div>
                <bdi dir="ltr">{expense.amount?.formatted}</bdi>
              </div>
            </td>
            <td>
              <div>{expense.invoiceDate}</div>
            </td>
            <td>
              <div>{expense.valueDate && format(new Date(expense.valueDate), 'yyyy-MM-dd')}</div>
            </td>
            <td>
              <div>{expense.description}</div>
            </td>
            <td>
              <EditMiscExpenseModal onDone={onChange} data={expense} />
              <DeleteMiscExpenseButton miscExpenseId={expense.id} onChange={onChange} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};
