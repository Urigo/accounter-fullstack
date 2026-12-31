import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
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
      payrollSalaryMonths1To9
      payrollSalaryMonths10To12
      otherPayments
      businessId
    }
  }
`;

/** The notes the form prints under the shareholders table, (1) to (5). */
const SHAREHOLDER_NOTES = [
  'נא לרשום קודם את בעלי המניות שהם בעלי שליטה.',
  'יש לסמן לכל בעל מניות שהוא בעל שליטה כמשמעותו בסעיף 32(9) לפקודה.',
  'אם החברה ציבורית, נא לרשום גם את אחוז ההחזקה של הציבור.',
  'יש לסמן לכל בעל מניות מהותי כמשמעותו בסעיף 88 לפקודה.',
  'תשלומים אחרים: כל תשלום אחר שנדרש כהוצאה בשנת המס וכן הכנסות זקופות.',
];

type Props = {
  data: ShareholdersSection_report$key;
};

/** The shareholders of the year (records 1020), editable. */
export function Form1214ShareholdersSection({ data }: Props): ReactElement {
  const { owner, shareholders } = useFragment(reportFragment, data);
  return (
    <Section
      id="shareholders"
      letter="ד"
      title="פרטים על בעלי מניות וסכומים שהחברה שילמה או זקפה לזכות בעלי המניות"
      subtitle="(לפי סדר יורד של אחוזי ההחזקה במניות המקנות זכות לדיבידנד לתום שנת המס) (1)"
    >
      <ShareholdersEditor ownerId={owner.id} shareholders={shareholders} />
      <ol className="mt-4 space-y-1 text-xs text-muted-foreground" lang="he">
        {SHAREHOLDER_NOTES.map((note, index) => (
          <li key={note}>
            ({index + 1}) {note}
          </li>
        ))}
      </ol>
    </Section>
  );
}
