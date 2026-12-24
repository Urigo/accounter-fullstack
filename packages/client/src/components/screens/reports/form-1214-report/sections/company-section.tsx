import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { t } from '../../../../../i18n/index.js';
import type { CompanySection_report$key } from '../../../../../relay/__generated__/CompanySection_report.graphql.js';
import { Form1214CompanyEditor, Form1214PreparerEditor } from '../company-editor.js';
import { useForm1214Report } from '../report-context.js';
import { Section } from './section-layout.js';

const reportFragment = graphql`
  fragment CompanySection_report on Report1214 {
    id
    profile {
      id
      company {
        registeredName
        phone {
          prefix
          number
        }
        fax {
          prefix
          number
        }
        email
        occupationDescription
        mailingAddress
        businessAddress
        booksAddress
        withholdingFileNumber
      }
      preparer {
        officeName
        contactName
        name
        profession
        licensedDealerNumber
        address
        phone {
          prefix
          number
        }
      }
    }
  }
`;

type Props = {
  data: CompanySection_report$key;
};

/**
 * The company details saved on top of the books, and the report's preparer. Each has its own
 * editor and is saved on its own.
 */
export function Form1214CompanySection({ data }: Props): ReactElement {
  const { company, preparer } = useFragment(reportFragment, data).profile;
  // A draft belongs to its year: another year starts a fresh one
  const { year } = useForm1214Report();
  return (
    <Section id="company" title={t('Company details')}>
      <div className="space-y-6">
        <Form1214CompanyEditor key={`company-${year}`} company={company} />
        <Form1214PreparerEditor key={`preparer-${year}`} preparer={preparer} />
      </div>
    </Section>
  );
}
