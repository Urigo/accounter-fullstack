import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { t } from '../../../../../i18n/index.js';
import type { DeclarationsSection_report$key } from '../../../../../relay/__generated__/DeclarationsSection_report.graphql.js';
import { Form1214DeclarationsEditor } from '../declarations-editor.js';
import { useForm1214Report } from '../report-context.js';
import { Section } from './section-layout.js';

const reportFragment = graphql`
  fragment DeclarationsSection_report on Report1214 {
    id
    profile {
      id
      declarations {
        hasTaxPlanningAction
        hadRelatedPartyTransactions
        controlsBodyOfPersons
        holdsRightsInBodyOfPersons
        appliesAccountingStandards
        directorsReceivedOpinion
        tookReportablePosition
        reportablePositions
        form6111Obligation
        financialStatementsAttached
        familyCompany {
          representativeFileNumber
        }
        isHouseCompany
        form1343Attached
        form1344Attached
        claimsCapitalInvestmentLawBenefits
        preferredEnterprise
        beneficiaryEnterprise {
          noticeDate
        }
        dividendDistributed
        specialYear {
          balanceSheetDate
        }
        foreignInvestors
        consolidatedReport
        partnerInPartnership
        isKibbutz
        requestsAdvancePayments
        hasBuildingIncome
        isTrustBeneficiary
        nonDeductibleSalaryExpenses
        fewMembersCompany62A
        partOfMultinationalGroup
        noBankAccount
        undistributedProfitsSection6Applies
        hasCapitalGainsAppendix
      }
    }
  }
`;

type Props = {
  data: DeclarationsSection_report$key;
};

/** The declarations of record 1000: the required yes/no answers and the optional ones. */
export function Form1214DeclarationsSection({ data }: Props): ReactElement {
  const { declarations } = useFragment(reportFragment, data).profile;
  // A draft belongs to its year: another year starts a fresh one
  const { year } = useForm1214Report();
  return (
    <Section id="declarations" title={t('Declarations')}>
      <Form1214DeclarationsEditor key={year} declarations={declarations} />
    </Section>
  );
}
