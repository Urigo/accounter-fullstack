import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { t } from '../../../../../i18n/index.js';
import type { ShareholdersSection_report$key } from '../../../../../relay/__generated__/ShareholdersSection_report.graphql.js';
import { ShareholdersEditor } from '../shareholders-editor.js';
import { Section } from './section-layout.js';

const reportFragment = graphql`
  fragment ShareholdersSection_report on Report1214 {
    id
    owner {
      id
    }
    shareholders {
      id
      idNumber
      fullName
      isControllingShareholder
      dividendRightsPercent
      votingRightsPercent
      otherRightsPercent
      isMaterialShareholder
      salaryMonths1To9
      salaryMonths10To12
      otherPayments
      businessId
    }
  }
`;

type Props = {
  data: ShareholdersSection_report$key;
};

/** The shareholders of the year (records 1020), editable. */
export function Form1214ShareholdersSection({ data }: Props): ReactElement {
  const { owner, shareholders } = useFragment(reportFragment, data);
  return (
    <Section id="shareholders" title={t('Shareholders')}>
      <ShareholdersEditor ownerId={owner.id} shareholders={shareholders} />
    </Section>
  );
}
