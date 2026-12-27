import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import type { ReportSections_report$key } from '../../../../relay/__generated__/ReportSections_report.graphql.js';
import { Form1214AmountsSection } from './sections/amounts-section.js';
import { Form1214CompanySection } from './sections/company-section.js';
import { Form1214DeclarationsSection } from './sections/declarations-section.js';
import { Form1214PartsNav } from './sections/parts-nav.js';
import { Form1214PreparerSection } from './sections/preparer-section.js';
import { Form1214RdInvestmentsSection } from './sections/rd-investments-section.js';
import { Form1214RelatedCompaniesSection } from './sections/related-companies-section.js';
import { Form1214ShareholdersSection } from './sections/shareholders-section.js';

const reportFragment = graphql`
  fragment ReportSections_report on Report1214 {
    id
    ...DeclarationsSection_report
    ...CompanySection_report
    ...RelatedCompaniesSection_report
    ...ShareholdersSection_report
    ...PreparerSection_report
    ...AmountsSection_report
    ...RdInvestmentsSection_report
  }
`;

type Props = {
  report: ReportSections_report$key;
};

/**
 * The data form 1214 is built from, laid out as the printed form: parts א to ה (its first page),
 * then parts ו to יח and the transmitter's box, and the R&D investments behind code 165. The form
 * is a Hebrew document, so its parts read right to left in both interface languages.
 */
export function Form1214ReportSections({ report }: Props): ReactElement {
  const data = useFragment(reportFragment, report);
  return (
    <div dir="rtl" className="space-y-4">
      <Form1214PartsNav />
      <Form1214DeclarationsSection data={data} />
      <Form1214CompanySection data={data} />
      <Form1214RelatedCompaniesSection data={data} />
      <Form1214ShareholdersSection data={data} />
      <Form1214PreparerSection data={data} />
      <Form1214AmountsSection data={data} />
      <Form1214RdInvestmentsSection data={data} />
    </div>
  );
}
