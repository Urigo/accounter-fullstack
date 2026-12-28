import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import type { PreparerSection_report$key } from '../../../../../relay/__generated__/PreparerSection_report.graphql.js';
import { Form1214PreparerEditor } from '../company-editor.js';
import { useForm1214Report } from '../report-context.js';
import { Section } from './section-layout.js';

const reportFragment = graphql`
  fragment PreparerSection_report on Report1214 {
    id
    profile {
      id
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
  data: PreparerSection_report$key;
};

/**
 * Part ה of the form: the directors' declaration, which is signed on paper, and the details of
 * whoever helped fill in the report.
 */
export function Form1214PreparerSection({ data }: Props): ReactElement {
  const { preparer } = useFragment(reportFragment, data).profile;
  // A draft belongs to its year: another year starts a fresh one
  const { year } = useForm1214Report();
  return (
    <Section id="preparer" letter="ה" title="הצהרת מנהלי החברה">
      <div className="space-y-6">
        <p className="text-sm leading-relaxed" lang="he">
          הריני מצהיר/ה שאין לחברה הכנסות נוספות לרבות הכנסות פטורות, מלבד אלו הכלולות בדוח זה וכן
          כי הפרטים והידיעות שנמסרו בדוח זה ובנספחיו הם נכונים מלאים ושלמים. ידוע לי, שאם המסמכים
          הוגשו באופן מקוון, עלי לשמור את המסמכים שצורפו ואת הקבלות המקוריות של התרומות.
        </p>
        <Form1214PreparerEditor key={year} preparer={preparer} />
      </div>
    </Section>
  );
}
