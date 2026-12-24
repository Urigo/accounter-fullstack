import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import type { ReportSections_report$key } from '../../../../relay/__generated__/ReportSections_report.graphql.js';
import { Form1214AmountsSection } from './sections/amounts-section.js';
import { Form1214CompanySection } from './sections/company-section.js';
import { Form1214DeclarationsSection } from './sections/declarations-section.js';
import { Form1214OtherDetailsSection } from './sections/other-details-section.js';
import { Form1214RdInvestmentsSection } from './sections/rd-investments-section.js';
import { Form1214RelatedCompaniesSection } from './sections/related-companies-section.js';
import { Form1214ShareholdersSection } from './sections/shareholders-section.js';

const reportFragment = graphql`
  fragment ReportSections_report on Report1214 {
    id
    ...ShareholdersSection_report
    ...CompanySection_report
    ...DeclarationsSection_report
    ...RelatedCompaniesSection_report
    ...RdInvestmentsSection_report
    ...AmountsSection_report
    ...OtherDetailsSection_report
  }
`;

type Props = {
  report: ReportSections_report$key;
};

/** The data form 1214 is built from, one section per part of the form. */
export function Form1214ReportSections({ report }: Props): ReactElement {
  const data = useFragment(reportFragment, report);
  return (
    <div className="space-y-4">
      <Form1214ShareholdersSection data={data} />
      <Form1214CompanySection data={data} />
      <Form1214DeclarationsSection data={data} />
      <Form1214RelatedCompaniesSection data={data} />
      <Form1214RdInvestmentsSection data={data} />
      <Form1214AmountsSection data={data} />
      <Form1214OtherDetailsSection data={data} />
    </div>
  );
}
