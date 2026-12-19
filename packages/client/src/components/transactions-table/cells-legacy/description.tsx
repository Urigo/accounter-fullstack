import { type ReactElement } from 'react';
import { TransactionsTableDescriptionFieldsFragmentDoc } from '../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../gql/index.js';
import { t } from '../../../i18n/index.js';
import { TableCell } from '../../ui/table.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment TransactionsTableDescriptionFields on Transaction {
    id
    sourceDescription
  }
`;

type Props = {
  data: FragmentType<typeof TransactionsTableDescriptionFieldsFragmentDoc>;
};

export const Description = ({ data }: Props): ReactElement => {
  const transaction = getFragmentData(TransactionsTableDescriptionFieldsFragmentDoc, data);
  const cellText =
    'sourceDescription' in transaction ? transaction.sourceDescription : t('Missing');

  return (
    <TableCell>
      <div className="flex flex-wrap">
        <div className="flex flex-col justify-center">{cellText}</div>
      </div>
    </TableCell>
  );
};
