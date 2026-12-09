import { useMemo, type ReactElement } from 'react';
import { getChargeTypeIcon, getChargeTypeName, type ChargeType } from '../../../helpers/index.js';
import { Tooltip } from '../../common/index.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment ChargesTableTypeFields on Charge {
    id
    __typename
  }
`;

type Props = {
  type: ChargeType;
};

export const TypeCell = ({ type }: Props): ReactElement => {
  const { text, icon } = useMemo(
    (): {
      text: string;
      icon: ReactElement;
    } => ({
      text: getChargeTypeName(type),
      icon: getChargeTypeIcon(type),
    }),
    [type],
  );
  return (
    <Tooltip content={text}>
      <span className="inline-flex size-8 items-center [&_svg]:size-4 justify-center rounded-full bg-blue-500 text-white">
        {icon}
      </span>
    </Tooltip>
  );
};
