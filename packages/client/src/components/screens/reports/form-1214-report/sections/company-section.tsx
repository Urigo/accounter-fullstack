import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import type { CompanySection_report$key } from '../../../../../relay/__generated__/CompanySection_report.graphql.js';
import { Form1214CompanyEditor } from '../company-editor.js';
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
      bankAccount {
        bank
        branch
        account
      }
    }
    companyDbValues {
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
  }
`;

type Props = {
  data: CompanySection_report$key;
};

/** Part ב of the form: the company details saved on top of the books, and its bank account. */
export function Form1214CompanySection({ data }: Props): ReactElement {
  const { profile, companyDbValues } = useFragment(reportFragment, data);
  // A draft belongs to its year: another year starts a fresh one
  const { year } = useForm1214Report();
  return (
    <Section id="company" letter="ב" title="פרטים על החברה">
      <Form1214CompanyEditor
        key={year}
        company={profile.company}
        bankAccount={profile.bankAccount}
        books={companyDbValues}
      />
    </Section>
  );
}
