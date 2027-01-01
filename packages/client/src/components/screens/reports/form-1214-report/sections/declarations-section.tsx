import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import type { DeclarationsSection_report$key } from '../../../../../relay/__generated__/DeclarationsSection_report.graphql.js';
import { Form1214DeclarationsEditor } from '../declarations-editor.js';
import { useForm1214Report } from '../report-context.js';
import { Section } from './section-layout.js';

const reportFragment = graphql`
  fragment DeclarationsSection_report on Report1214 {
    id
    form6111TurnoverThreshold
    declarationDefaults {
      claimsCapitalInvestmentLawBenefits
      preferredEnterprise
      dividendDistributed
      form1344Attached
    }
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
      qualifyingCompany {
        purchased
        israeliPurchaseAmount
        foreignPurchaseAmount
        amortizationClaimed
        amortizationAmount
      }
    }
  }
`;

type Props = {
  data: DeclarationsSection_report$key;
};

/** Part א of the form: the declarations of record 1000 and the "qualifying company" purchase. */
export function Form1214DeclarationsSection({ data }: Props): ReactElement {
  const report = useFragment(reportFragment, data);
  const { declarations, qualifyingCompany } = report.profile;
  // A draft belongs to its year: another year starts a fresh one
  const { year } = useForm1214Report();
  return (
    <Section
      id="declarations"
      letter="א"
      title="פרטים על החברה ונספחים שיש לצרף לדוח"
      subtitle="(יש לסמן במשבצת המתאימה)"
    >
      <Form1214DeclarationsEditor
        key={year}
        declarations={declarations}
        qualifyingCompany={qualifyingCompany}
        regimeDefaults={report.declarationDefaults}
        bookAnswers={report.declarationDefaults}
        turnoverThreshold={report.form6111TurnoverThreshold}
      />
    </Section>
  );
}
