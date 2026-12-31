import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import type { Shaam6111ReportContent_data$key } from '../../../../relay/__generated__/Shaam6111ReportContent_data.graphql.js';
import type { ValidationIssues_validation$key } from '../../../../relay/__generated__/ValidationIssues_validation.graphql.js';
import { ROUTES } from '../../../../router/routes.js';
import { Button } from '../../../ui/button.js';
import { Tabs, TabsList, TabsTrigger } from '../../../ui/tabs.js';
import { Shaam6111SigningNote } from '../shaam-6111-signature/signing-note.js';
import { FormForSignatureButton } from '../tax-form-print-kit/index.js';
import { BalanceSheetTab } from './balance-sheet-tab.js';
import { Shaam6111DownloadButton } from './download-button.js';
import { HeaderTab } from './header-tab.js';
import { ProfitAndLossTab } from './profit-and-loss-tab.js';
import { TaxAdjustmentTab } from './tax-adjustment-tab.js';
import { Shaam6111ValidationIssues, validationIssuesFragment } from './validation-issues.js';

const dataFragment = graphql`
  fragment Shaam6111ReportContent_data on Shaam6111Data {
    id
    ...HeaderTab_data
    ...ProfitAndLossTab_data
    ...TaxAdjustmentTab_data
    ...BalanceSheetTab_data
  }
`;

type Shaam6111ReportContentProps = {
  data: Shaam6111ReportContent_data$key;
  referenceData?: Shaam6111ReportContent_data$key;
  /** The company's registered name, as the annual forms print it */
  companyName: string;
  validation: ValidationIssues_validation$key;
  selectedBusiness: string;
  selectedYear: string;
  referenceYear?: string;
  taxAdjustmentOverrides: readonly { code: number; amount: number }[];
  /** Reloads the report after its settings change */
  onSettingsSaved?: () => void;
};

export function Shaam6111ReportContent({
  data,
  referenceData,
  companyName,
  validation,
  selectedBusiness,
  selectedYear,
  referenceYear,
  taxAdjustmentOverrides,
  onSettingsSaved,
}: Shaam6111ReportContentProps) {
  const reportData = useFragment(dataFragment, data);
  const { isValid, issues } = useFragment(validationIssuesFragment, validation);
  const headerWarnings = issues
    .filter(issue => issue.path?.startsWith('header'))
    .map(issue => serverText(issue.message));
  const year = Number.parseInt(selectedYear, 10);
  const referenceReportData = useFragment(dataFragment, referenceData) ?? undefined;
  const [activeTab, setActiveTab] = useState('header');
  const [showEmptyFields, setShowEmptyFields] = useState(true);

  return (
    <div className="p-4 border-gray-300" dir="rtl">
      <div className="flex justify-between items-center mb-4">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <Button
              variant={showEmptyFields ? 'outline' : 'default'}
              size="sm"
              onClick={() => setShowEmptyFields(!showEmptyFields)}
              className="flex items-center gap-2"
            >
              {showEmptyFields ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              {showEmptyFields ? 'הסתר שדות ריקים' : 'הצג שדות ריקים'}
            </Button>
            <span className="text-sm text-gray-500">
              {showEmptyFields ? 'מציג את כל השדות' : 'מציג רק שדות עם נתונים'}
            </span>
          </div>
        </div>
        <div className="flex gap-2">
          <FormForSignatureButton
            href={ROUTES.REPORTS.SHAAM_6111_SIGNATURE(year, selectedBusiness)}
            disabledReason={
              isValid ? undefined : t('Resolve the blocking issues to download the file')
            }
          />
          <Shaam6111DownloadButton year={year} businessId={selectedBusiness} disabled={!isValid} />
        </div>
      </div>
      <div className="mb-4">
        <Shaam6111SigningNote />
      </div>
      <Shaam6111ValidationIssues validation={validation} />
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid grid-cols-4 w-full" dir="rtl">
          <TabsTrigger value="header">פרטים מזהים</TabsTrigger>
          <TabsTrigger value="profitLoss">חלק א: נתוני רווח והפסד</TabsTrigger>
          <TabsTrigger value="taxAdjustment">חלק ב: נתוני דוח התאמה למס</TabsTrigger>
          <TabsTrigger value="balanceSheet">חלק ג: נתוני המאזן</TabsTrigger>
        </TabsList>

        <HeaderTab
          data={reportData}
          companyName={companyName}
          businessId={selectedBusiness}
          year={year}
          warnings={headerWarnings}
          onSettingsSaved={onSettingsSaved}
        />

        <ProfitAndLossTab
          selectedYear={selectedYear}
          referenceYear={referenceYear}
          data={reportData}
          referenceData={referenceReportData}
          showEmptyFields={showEmptyFields}
        />

        <TaxAdjustmentTab
          data={reportData}
          referenceData={referenceReportData}
          referenceYear={referenceYear}
          showEmptyFields={showEmptyFields}
          businessId={selectedBusiness}
          year={year}
          overrides={taxAdjustmentOverrides}
          onOverridesSaved={onSettingsSaved}
        />

        <BalanceSheetTab
          data={reportData}
          referenceData={referenceReportData}
          selectedYear={selectedYear}
          referenceYear={referenceYear}
          showEmptyFields={showEmptyFields}
        />
      </Tabs>
    </div>
  );
}
