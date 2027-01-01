import type { ReactElement } from 'react';
import { DocumentType } from '../../../gql/graphql.js';
import { getDocumentNameFromType } from '../../../helpers/index.js';
import { PossibleDuplicatesBadge } from '../../common/documents/possible-duplicates.js';
import { Indicator } from '../../ui/indicator.js';
import type { DocumentsTableRowType } from '../columns.js';

type Props = {
  document: DocumentsTableRowType;
  isOpen: boolean;
};

export const TypeCell = ({
  document: { documentType, possibleDuplicates },
  isOpen,
}: Props): ReactElement => {
  const isError = !documentType || documentType === DocumentType.Unprocessed;
  const cellText = documentType ?? DocumentType.Unprocessed;
  const color = isError ? 'red' : isOpen ? 'orange' : 'blue';

  return (
    <div className="flex flex-wrap">
      <div className="flex flex-col justify-center gap-1 whitespace-normal">
        <Indicator inline size={12} disabled={!isError && !isOpen} color={color}>
          <p>{getDocumentNameFromType(cellText)}</p>
        </Indicator>
        <PossibleDuplicatesBadge duplicates={possibleDuplicates} />
      </div>
    </div>
  );
};
