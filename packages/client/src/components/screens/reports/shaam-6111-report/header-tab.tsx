'use client';

import type { ReactElement } from 'react';
import { AlertTriangle } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { Link } from 'react-router';
import {
  BusinessType,
  IfrsReportingOption,
  ReportingMethod,
} from '../../../../gql/schema-types.js';
import { direction, t } from '../../../../i18n/index.js';
import type { HeaderTab_business$key } from '../../../../relay/__generated__/HeaderTab_business.graphql.js';
import type { HeaderTab_data$key } from '../../../../relay/__generated__/HeaderTab_data.graphql.js';
import { ROUTES } from '../../../../router/routes.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Button } from '../../../ui/button.js';
import { TabsContent } from '../../../ui/tabs.js';
import { CheckOption, ChoiceQuestion, FormBox, InlineValue } from './form-parts.js';
import {
  ACCOUNTING_METHOD_OPTIONS,
  ACCOUNTING_SYSTEM_OPTIONS,
  AUDIT_OPINION_OPTIONS,
  BUSINESS_TYPE_OPTIONS,
  CURRENCY_TYPE_OPTIONS,
  IFRS_REPORTING_OPTIONS,
  ifrsImplementationYearOf,
  REPORTING_METHOD_OPTIONS,
  softwareRegistrationNumberOf,
} from './header-labels.js';
import { HeaderSettingsDialog } from './header-settings-dialog.js';
import { useCanEditShaam6111Settings } from './use-can-edit-settings.js';

const dataFragment = graphql`
  fragment HeaderTab_data on Shaam6111Data {
    id
    header {
      taxYear
      businessDescription
      taxFileNumber
      idNumber
      vatFileNumber
      withholdingTaxFileNumber
      businessType
      reportingMethod
      currencyType
      amountsInThousands
      accountingMethod
      accountingSystem
      softwareRegistrationNumber
      isPartnership
      partnershipCount
      partnershipProfitShare
      ifrsImplementationYear
      ifrsReportingOption

      includesProfitLoss
      includesTaxAdjustment
      includesBalanceSheet

      industryCode
      auditOpinionType
    }
  }
`;
const businessFragment = graphql`
  fragment HeaderTab_business on Business {
    id
    name
  }
`;

type HeaderTabProps = {
  data: HeaderTab_data$key;
  businessInfo: HeaderTab_business$key;
  businessId: string;
  year: number;
  /** Header warnings (unset fields), from the report validation */
  warnings: string[];
  onSettingsSaved?: () => void;
};

export function HeaderTab({
  data,
  businessInfo,
  businessId,
  year,
  warnings,
  onSettingsSaved,
}: HeaderTabProps): ReactElement {
  const { header } = useFragment(dataFragment, data);
  const business = useFragment(businessFragment, businessInfo);
  const canEdit = useCanEditShaam6111Settings(businessId);
  const dollarRegulations = header.reportingMethod === ReportingMethod.DollarRegulations;
  const softwareRegistrationNumber = softwareRegistrationNumberOf(
    header.softwareRegistrationNumber,
  );
  const softwareRegistered = !!softwareRegistrationNumber;
  const isPartnership = !!header.isPartnership;
  const ifrsOption = IFRS_REPORTING_OPTIONS.find(
    option =>
      option.value === header.ifrsReportingOption && option.value !== IfrsReportingOption.None,
  );
  const ifrsImplementationYear = ifrsImplementationYearOf(header.ifrsImplementationYear);
  const ifrs = !!ifrsImplementationYear || !!ifrsOption;
  return (
    <TabsContent value="header" className="pt-4">
      {canEdit && (
        <div className="mx-auto mb-4 flex max-w-4xl justify-end gap-2" dir="rtl">
          <Button asChild variant="outline" size="sm">
            {/* industry code, business type and methods are the business's, not the year's */}
            <Link to={ROUTES.BUSINESSES.DETAIL_TAB(businessId, 'admin')}>
              פרטי העסק (ענף, סוג עסק, שיטות)
            </Link>
          </Button>
          <HeaderSettingsDialog
            businessId={businessId}
            year={year}
            initialValues={header}
            onSaved={onSettingsSaved}
          />
        </div>
      )}
      {warnings.length > 0 && (
        <Alert
          className="mx-auto mb-4 max-w-4xl border-amber-300 bg-amber-50 text-amber-900"
          dir={direction}
        >
          <AlertTriangle className="h-4 w-4 text-amber-700!" />
          <AlertTitle>{t('Header fields to set')}</AlertTitle>
          <AlertDescription>
            <ul className="list-disc ps-4">
              {warnings.map(warning => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      <div className="mx-auto max-w-4xl space-y-4" dir="rtl">
        <h3 className="text-lg font-bold">פרטים מזהים</h3>

        <section className="overflow-hidden rounded-lg border border-border bg-card">
          <div className="grid grid-cols-1 md:grid-cols-2">
            <FormBox label="השם הרשום" value={business.name} />
            <FormBox
              label="תיאור העיסוק המדווח"
              value={header.businessDescription}
              className="border-t md:border-s md:border-t-0"
            />
          </div>
          <div className="grid grid-cols-2 border-t border-border md:grid-cols-4">
            <FormBox label="מספר תיק" value={header.taxFileNumber} ltr />
            <FormBox label="מספר זהות בעל העסק" value={header.idNumber} ltr className="border-s" />
            <FormBox
              label='תיק מדווח למע"מ'
              value={header.vatFileNumber}
              ltr
              className="border-t md:border-s md:border-t-0"
            />
            <FormBox
              label="מספר תיק ניכויים"
              value={header.withholdingTaxFileNumber}
              ltr
              className="border-s border-t md:border-t-0"
            />
          </div>
        </section>

        <section className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
          <ChoiceQuestion question="סוג העסק המדווח">
            {BUSINESS_TYPE_OPTIONS.filter(
              option =>
                option.value !== BusinessType.Combination ||
                header.businessType === BusinessType.Combination,
            ).map(option => (
              <CheckOption
                key={option.value}
                code={option.code}
                checked={header.businessType === option.value}
              >
                {option.text}
              </CheckOption>
            ))}
          </ChoiceQuestion>

          <ChoiceQuestion question="שיטת דיווח">
            {REPORTING_METHOD_OPTIONS.map(option => (
              <CheckOption
                key={option.value}
                code={option.code}
                checked={header.reportingMethod === option.value}
              >
                {option.text}
                {option.value === ReportingMethod.DollarRegulations && ':'}
              </CheckOption>
            ))}
            {CURRENCY_TYPE_OPTIONS.map(option => (
              <CheckOption
                key={option.value}
                checked={dollarRegulations && header.currencyType === option.value}
              >
                {option.text}
              </CheckOption>
            ))}
            <span className="ms-auto">
              <CheckOption checked={header.amountsInThousands}>
                הסכום באלפי שקלים / דולרים
              </CheckOption>
            </span>
          </ChoiceQuestion>

          <div className="grid grid-cols-1 md:grid-cols-2">
            <ChoiceQuestion question="שיטת חשבונאות">
              {ACCOUNTING_METHOD_OPTIONS.map(option => (
                <CheckOption
                  key={option.value}
                  code={option.code}
                  checked={header.accountingMethod === option.value}
                >
                  {option.text}
                </CheckOption>
              ))}
            </ChoiceQuestion>
            <ChoiceQuestion
              question="הנהלת חשבונות של העסק המדווח"
              className="border-t border-border md:border-s md:border-t-0"
            >
              {ACCOUNTING_SYSTEM_OPTIONS.map(option => (
                <CheckOption
                  key={option.value}
                  code={option.code}
                  checked={header.accountingSystem === option.value}
                >
                  {option.text}
                </CheckOption>
              ))}
            </ChoiceQuestion>
          </div>

          <ChoiceQuestion question="חייב ברישום תוכנה">
            <CheckOption checked={!softwareRegistered}>לא</CheckOption>
            <CheckOption checked={softwareRegistered}>כן, מספר תעודת רישום</CheckOption>
            <InlineValue value={softwareRegistrationNumber} />
          </ChoiceQuestion>

          <ChoiceQuestion question='דו"ח זה בגין שותפות'>
            <CheckOption checked={!isPartnership}>לא</CheckOption>
            <CheckOption checked={isPartnership}>כן, מספר השותפים</CheckOption>
            <InlineValue value={isPartnership ? header.partnershipCount : null} />
            <span className="text-sm text-muted-foreground">חלקי ברווחי השותפות</span>
            <InlineValue value={isPartnership ? header.partnershipProfitShare : null} />
            <span className="text-sm text-muted-foreground">%</span>
          </ChoiceQuestion>

          <ChoiceQuestion question="יישום תקני חשבונאות (IFRS)">
            <CheckOption checked={!ifrs}>לא</CheckOption>
            <CheckOption checked={ifrs}>כן, החל משנת המס</CheckOption>
            <InlineValue value={ifrsImplementationYear} />
            <span className="text-sm text-muted-foreground">דווח בחלופה</span>
            <InlineValue value={ifrsOption?.code} />
            <span className="text-sm text-muted-foreground">
              {ifrsOption ? ifrsOption.text : '(1, 2 או 3 מה"ב 7/2010)'}
            </span>
          </ChoiceQuestion>

          <div className="grid grid-cols-1 md:grid-cols-3">
            <ChoiceQuestion question="מצורפים בזאת" className="md:col-span-2">
              <CheckOption checked={header.includesProfitLoss}>דו"ח רווח והפסד</CheckOption>
              <CheckOption checked={header.includesTaxAdjustment}>דו"ח התאמה למס</CheckOption>
              <CheckOption checked={header.includesBalanceSheet}>מאזן</CheckOption>
            </ChoiceQuestion>
            <FormBox
              label="מספר ענף כלכלי של העסק המדווח"
              value={header.industryCode}
              ltr
              className="border-t md:border-s md:border-t-0"
            />
          </div>
        </section>

        <section className="overflow-hidden rounded-lg border border-border bg-card">
          <h4 className="bg-muted px-3 py-2 text-sm font-bold">חוות דעת המבקר</h4>
          <div className="grid grid-cols-1 gap-x-3 gap-y-1 border-t border-border px-3 py-2 md:grid-cols-2">
            {AUDIT_OPINION_OPTIONS.map(option => (
              <div key={option.value}>
                <CheckOption code={option.code} checked={header.auditOpinionType === option.value}>
                  {option.text}
                </CheckOption>
              </div>
            ))}
          </div>
        </section>
      </div>
    </TabsContent>
  );
}
