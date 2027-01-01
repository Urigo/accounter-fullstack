/**
 * The tax reports a replay reads, each as the GraphQL query the app's own screen is built on. Only
 * queries: nothing here saves, finalizes or locks.
 *
 * A query lists every figure the report shows and leaves out what cannot differ meaningfully
 * between two versions of the code on the same data: formatted copies of amounts, generation
 * timestamps, and the stored settings a person typed. Fields a version's API does not have are cut
 * from the query for that version (`fit-query.ts`).
 */

export type ReportVariables = {
  ownerId: string;
  year: number;
  /** 1-12, for monthly reports. */
  month: number;
};

export type ReportDefinition = {
  /** The name `--reports` takes. */
  key: string;
  title: string;
  frequency: 'monthly' | 'yearly';
  query: string;
  variables: (period: ReportVariables) => Record<string, unknown>;
  /**
   * How the rows of a list are told apart, by the list's path in the response (`a.b.c`, field
   * names only): the first of these fields that every row has a value for. A dotted name reads a
   * nested field. Lists not named here use `code`, `key` or `id`, and rows with none of those are
   * compared as a set.
   */
  rowKeys?: Record<string, string[]>;
  /**
   * Blanks what a generated file carries that differs between any two runs (when it was made, a
   * random file id). Runs on the response, before files are split into lines.
   */
  prepare?: (data: unknown) => unknown;
  /** String fields holding a file: compared line by line (as a set of lines), not as one value. */
  textFields?: string[];
  /** The same, for files returned base64-encoded. */
  base64TextFields?: string[];
};

const pad = (n: number) => String(n).padStart(2, '0');

const blank = (text: string, from: number, to: number) =>
  text.length >= to ? text.slice(0, from) + '#'.repeat(to - from) + text.slice(to) : text;

/**
 * PCN874's opening record: `O`, the VAT number (9), the month (6), the report type (1), then the
 * day the file was made (8). The day is blanked: a replay that runs past midnight would differ.
 */
export function stabilizePcn874(content: string): string {
  return content.startsWith('O') ? blank(content, 17, 25) : content;
}

/** The offsets of the uniform format's `A000` record (INI.TXT), by the format's field numbers. */
const UNIFORM_PRIMARY_ID = [33, 48] as const; // field 1004
const UNIFORM_PROCESS_START = [382, 394] as const; // fields 1026 and 1027

/** The file id every generation draws at random, as the INI file's first record states it. */
function uniformPrimaryId(ini: string): string | null {
  const id = ini.startsWith('A000') ? ini.slice(...UNIFORM_PRIMARY_ID) : '';
  return /^\d{15}$/.test(id) ? id : null;
}

/** Blanks the random file id and, in INI.TXT, when the generation started. */
export function stabilizeUniformFormat(text: string, primaryId: string | null): string {
  const stable = text.startsWith('A000') ? blank(text, ...UNIFORM_PROCESS_START) : text;
  return primaryId ? stable.replaceAll(primaryId, '#'.repeat(primaryId.length)) : stable;
}

const AMOUNT = '{ raw currency }';
const ENTITY = '{ id name }';

const VAT_RECORD = `{
  documentId chargeId documentSerial documentDate chargeDate recordType vatNumber allocationNumber
  isProperty chargeAccountantStatus
  business ${ENTITY}
  amount ${AMOUNT}
  localAmount ${AMOUNT}
  localVat ${AMOUNT}
  localVatAfterDeduction ${AMOUNT}
  roundedLocalVatAfterDeduction ${AMOUNT}
  foreignVat ${AMOUNT}
  foreignVatAfterDeduction ${AMOUNT}
  taxReducedLocalAmount ${AMOUNT}
  taxReducedForeignAmount ${AMOUNT}
}`;
const GROUP_COUNTS = '{ toDo inProgress done }';

const COMMENTARY = `{
  amount ${AMOUNT}
  records {
    sortCode { key name }
    amount ${AMOUNT}
    records { financialEntity ${ENTITY} amount ${AMOUNT} }
  }
}`;
const COMMENTARY_KEYS = ['sortCode.key', 'financialEntity.id'];

const DEPRECIATION_SUMMARY = `{
  originalCost reportYearDelta totalDepreciableCosts reportYearClaimedDepreciation
  pastYearsAccumulatedDepreciation totalDepreciation netValue reportYearRefundedCost
  reportYearDisposedCost reportYearDisposedDepreciation reportYearDepreciationCorrection
  reportYearDisposalProceeds reportYearDisposalGainLoss
}`;

const ISSUE_1214 = '{ severity ruleId code recordType recordIndex path message specRef }';

const FIGURE = '{ exact shown text }';
const STATEMENT_ROW = `{ key kind label noteNumber footnote current ${FIGURE} prior ${FIGURE} }`;

export const REPORTS: ReportDefinition[] = [
  {
    key: 'vat',
    title: 'VAT report',
    frequency: 'monthly',
    query: /* GraphQL */ `
      query ReplayVatReport($filters: VatReportFilter) {
        vatReport(filters: $filters) {
          summary {
            salesRecordCount inputsCount
            taxableSalesAmount ${AMOUNT}
            taxableSalesVat ${AMOUNT}
            zeroValOrExemptSalesAmount ${AMOUNT}
            equipmentInputsVat ${AMOUNT}
            otherInputsVat ${AMOUNT}
            totalVat ${AMOUNT}
          }
          income ${VAT_RECORD}
          expenses ${VAT_RECORD}
          incompleteDocuments { id blocksFiling reasons charge { id } document { id } }
          missingInfo { id }
          differentMonthDoc { id }
          differentMonthDocGroups ${GROUP_COUNTS}
          otherCharges { id }
          otherChargeGroups ${GROUP_COUNTS}
          businessTrips { id }
          vatPayments { id }
        }
      }
    `,
    variables: ({ ownerId, year, month }) => ({
      filters: { financialEntityId: ownerId, monthDate: `${year}-${pad(month)}-15` },
    }),
    rowKeys: {
      'vatReport.income': ['documentId', 'chargeId'],
      'vatReport.expenses': ['documentId', 'chargeId'],
    },
  },
  {
    key: 'pcn874',
    title: 'PCN874 file',
    frequency: 'monthly',
    query: /* GraphQL */ `
      query ReplayPcn874($monthDate: TimelessDate!, $financialEntityId: UUID!) {
        pcnFile(monthDate: $monthDate, financialEntityId: $financialEntityId) {
          reportContent
        }
      }
    `,
    variables: ({ ownerId, year, month }) => ({
      financialEntityId: ownerId,
      monthDate: `${year}-${pad(month)}-15`,
    }),
    prepare: data => {
      const file = (data as { pcnFile?: { reportContent?: unknown } | null })?.pcnFile;
      return file && typeof file.reportContent === 'string'
        ? { pcnFile: { ...file, reportContent: stabilizePcn874(file.reportContent) } }
        : data;
    },
    textFields: ['pcnFile.reportContent'],
  },
  {
    key: 'tax-report',
    title: 'Tax adjustment report',
    frequency: 'yearly',
    query: /* GraphQL */ `
      query ReplayTaxReport($year: Int!) {
        taxReport(reportYear: $year, referenceYears: []) {
          report {
            year taxRate specialTaxRate mixedRateLoss warnings
            profitBeforeTax ${COMMENTARY}
            researchAndDevelopmentExpensesByRecords ${COMMENTARY}
            researchAndDevelopmentExpensesForTax ${AMOUNT}
            fines ${COMMENTARY}
            untaxableGifts ${COMMENTARY}
            businessTripsExcessExpensesAmount ${AMOUNT}
            salaryExcessExpensesAmount ${AMOUNT}
            reserves ${COMMENTARY}
            nontaxableLinkage ${COMMENTARY}
            donations ${COMMENTARY}
            priorPeriodAdjustments ${COMMENTARY}
            securitiesFairValue ${COMMENTARY}
            capitalLoss ${AMOUNT}
            capitalLossOffset ${AMOUNT}
            donationsTaxCredit ${AMOUNT}
            uncreditedDonations ${AMOUNT}
            foreignTaxCredit ${AMOUNT}
            adjustedProfit ${AMOUNT}
            taxableIncome ${AMOUNT}
            taxableIncomeLoss ${AMOUNT}
            taxableLoss ${AMOUNT}
            specialTaxableIncome ${COMMENTARY}
            specialTaxableIncomeLoss ${AMOUNT}
            annualTaxExpense ${AMOUNT}
          }
        }
      }
    `,
    variables: ({ year }) => ({ year }),
    rowKeys: { '*.records': COMMENTARY_KEYS },
  },
  {
    key: 'tax-document',
    title: 'Tax adjustment document',
    frequency: 'yearly',
    query: /* GraphQL */ `
      query ReplayTaxAdjustmentDocument($year: Int!, $ownerId: UUID) {
        taxAdjustmentDocument(year: $year, ownerId: $ownerId, version: DRAFT) {
          status periodEnd
          company { name registrationNumber }
          table { title subtitle currency rows { key kind label figure ${FIGURE} } }
          checks { key status message details }
        }
      }
    `,
    variables: ({ ownerId, year }) => ({ ownerId, year }),
  },
  {
    key: 'profit-and-loss',
    title: 'Profit and loss report',
    frequency: 'yearly',
    query: /* GraphQL */ `
      query ReplayProfitAndLoss($year: Int!) {
        profitAndLossReport(reportYear: $year, referenceYears: []) {
          report {
            year
            revenue ${COMMENTARY}
            costOfSales ${COMMENTARY}
            grossProfit ${AMOUNT}
            researchAndDevelopmentExpenses ${COMMENTARY}
            marketingExpenses ${COMMENTARY}
            managementAndGeneralExpenses ${COMMENTARY}
            operatingProfit ${AMOUNT}
            financialExpenses ${COMMENTARY}
            otherIncome ${COMMENTARY}
            profitBeforeTax ${AMOUNT}
            tax ${AMOUNT}
            netProfit ${AMOUNT}
          }
        }
      }
    `,
    variables: ({ year }) => ({ year }),
    rowKeys: { '*.records': COMMENTARY_KEYS },
  },
  {
    key: 'form-6111',
    title: 'Form 6111',
    frequency: 'yearly',
    query: /* GraphQL */ `
      query ReplayShaam6111($year: Int!, $businessId: UUID) {
        shaam6111(year: $year, businessId: $businessId) {
          year
          data {
            individualOrCompany
            header {
              taxFileNumber
              taxYear
              idNumber
              vatFileNumber
              withholdingTaxFileNumber
              industryCode
              businessDescription
              businessType
              reportingMethod
              accountingMethod
              accountingSystem
              isPartnership
              partnershipCount
              partnershipProfitShare
              includesProfitLoss
              includesTaxAdjustment
              includesBalanceSheet
              profitLossEntryCount
              taxAdjustmentEntryCount
              balanceSheetEntryCount
              ifrsImplementationYear
              ifrsReportingOption
              softwareRegistrationNumber
              currencyType
              auditOpinionType
              amountsInThousands
            }
            profitAndLoss {
              code
              label
              amount
              computedAmount
            }
            taxAdjustment {
              code
              label
              amount
              computedAmount
            }
            balanceSheet {
              code
              label
              amount
              computedAmount
            }
          }
          taxAdjustmentOverrides {
            code
            amount
          }
          validation {
            isValid
            issues {
              severity
              ruleId
              path
              message
            }
          }
          file {
            reportContent
          }
        }
      }
    `,
    variables: ({ ownerId, year }) => ({ businessId: ownerId, year }),
    textFields: ['shaam6111.file.reportContent'],
  },
  {
    key: 'form-1214',
    title: 'Form 1214',
    frequency: 'yearly',
    query: /* GraphQL */ `
      query ReplayReport1214($year: Int!, $ownerId: UUID) {
        report1214(year: $year, ownerId: $ownerId) {
          year
          amounts { code label amount computedAmount defaultAmount source }
          shareholders {
            id fullName idNumber isControllingShareholder isMaterialShareholder
            votingRightsPercent dividendRightsPercent otherRightsPercent
            salaryMonths1To9 salaryMonths10To12 payrollSalaryMonths1To9 payrollSalaryMonths10To12
            otherPayments
          }
          validation { isValid errors ${ISSUE_1214} warnings ${ISSUE_1214} }
          file {
            encodedContent
            omittedZeroCodes { code record recordIndex }
            warnings ${ISSUE_1214}
          }
        }
      }
    `,
    variables: ({ ownerId, year }) => ({ ownerId, year }),
    base64TextFields: ['report1214.file.encodedContent'],
  },
  {
    key: 'forms-1322',
    title: 'Forms 1322 and 1325',
    frequency: 'yearly',
    query: /* GraphQL */ `
      query ReplayReport1322($year: Int!, $ownerId: UUID) {
        report1322(year: $year, ownerId: $ownerId, version: DRAFT) {
          status
          companyName
          taxFileNumber
          taxRate
          salesTotal
          annualTurnover
          nonTradedSaleCount
          nonTradedTurnover
          lossesCarriedForward
          forms {
            key
            foreignAsset
            period
            transactionSymbol
            soldToRelatedParty
            boughtFromRelatedParty
            reit
            withholdingAccounts {
              bankNumber
              branchNumber
              accountNumber
            }
            forms867Count
            rows {
              rowId
              saleId
              security
              boughtBeforeListing
              quantity
              purchaseDate
              originalPrice
              indexRatio
              adjustedPrice
              saleDate
              consideration
              realGain
              loss
            }
            totalRealGain
            totalLoss
            gain
            currentLossOffset
            carriedLossOffset
            otherCapitalLossOffset
            businessLossOffset
            taxableIncome
            salesTotal
            lossesCarriedForward
          }
          checks {
            key
            status
            message
            details
          }
        }
      }
    `,
    variables: ({ ownerId, year }) => ({ ownerId, year }),
    rowKeys: { 'report1322.forms.rows': ['rowId'] },
  },
  {
    key: 'form-1323',
    title: 'Form 1323',
    frequency: 'yearly',
    query: /* GraphQL */ `
      query ReplayReport1323($year: Int!, $ownerId: UUID) {
        report1323(year: $year, ownerId: $ownerId, version: DRAFT) {
          status
          companyName
          taxFileNumber
          taxRate
          hasContent
          amounts {
            field
            amount
            carried
            countries {
              cellId
              amount
            }
          }
          otherIncomeDescription
          refundDeclared
          foreignTaxCredit {
            kind
            income
            incomeCounted
            taxOnForm
            taxCounted
            israeliTax
            otherTax
            taxInBooks
            carriedTax
            typedTax
            credited
            unused
          }
          checks {
            key
            status
            message
            details
          }
        }
      }
    `,
    variables: ({ ownerId, year }) => ({ ownerId, year }),
    rowKeys: {
      'report1323.amounts': ['field'],
      'report1323.amounts.countries': ['cellId'],
      'report1323.foreignTaxCredit': ['kind'],
    },
  },
  {
    key: 'form-1344',
    title: 'Form 1344',
    frequency: 'yearly',
    query: /* GraphQL */ `
      query ReplayReport1344($year: Int!, $ownerId: UUID) {
        report1344(year: $year, ownerId: $ownerId) {
          required
          companyName
          fileNumber
          columns {
            column
            field1214
            opening {
              amount
              suggestedAmount
              suggestedFrom
            }
            currentYear {
              amount
              computedAmount
              source
            }
            total
            utilized {
              amount
              computedAmount
              source
            }
            carriedForward
          }
          issues {
            code
            severity
            message
            column
          }
        }
      }
    `,
    variables: ({ ownerId, year }) => ({ ownerId, year }),
    rowKeys: {
      'report1344.columns': ['column'],
      'report1344.issues': ['code', 'column'],
    },
  },
  {
    key: 'depreciation',
    title: 'Depreciation report and form 1342',
    frequency: 'yearly',
    query: /* GraphQL */ `
      query ReplayDepreciationReport($filters: DepreciationReportFilter) {
        depreciationReport(filters: $filters) {
          year
          summary ${DEPRECIATION_SUMMARY}
          categories {
            category { id name percentage }
            summary ${DEPRECIATION_SUMMARY}
            records {
              id chargeId description purchaseDate activationDate disposalDate
              statutoryDepreciationRate claimedDepreciationRate originalCost reportYearDelta
              totalDepreciableCosts reportYearClaimedDepreciation pastYearsAccumulatedDepreciation
              totalDepreciation netValue reportYearRefundedCost reportYearDisposedCost
              reportYearDisposedDepreciation reportYearDepreciationCorrection
              reportYearDisposalProceeds reportYearDisposalGainLoss
            }
          }
          form1342 {
            totalYearDepreciation
            header { name taxFileNumber assessingOffice taxYear }
            rows {
              id kind label categoryNumber description purchaseDate activationDate originalCost
              yearChanges totalDepreciableCost statutoryRate claimedRate yearDepreciation
              pastAccumulatedDepreciation totalDepreciation netValue
              notes { code text }
            }
          }
        }
      }
    `,
    variables: ({ year }) => ({ filters: { year } }),
    rowKeys: { 'depreciationReport.categories': ['category.id'] },
  },
  {
    key: 'financial-statements',
    title: 'Financial statements (draft)',
    frequency: 'yearly',
    query: /* GraphQL */ `
      query ReplayFinancialStatements($year: Int!, $ownerId: UUID) {
        financialStatements(year: $year, ownerId: $ownerId, version: DRAFT) {
          status hasComparatives periodEnd priorPeriodEnd priorSource integralNotesLine
          company { name registrationNumber }
          balanceSheet { rows ${STATEMENT_ROW} }
          profitAndLoss { rows ${STATEMENT_ROW} }
          retainedEarnings { title dividendInBrackets rows ${STATEMENT_ROW} }
          notes {
            key number title
            blocks {
              __typename
              ... on FinancialStatementsBreakdownBlock { rows ${STATEMENT_ROW} total ${STATEMENT_ROW} }
              ... on FinancialStatementsTableBlock {
                columns headerGroups { label span } tableRows totalRow
              }
              ... on FinancialStatementsTextBlock { paragraphs }
            }
          }
          footnotes { marker text }
          checks { key status message details }
        }
      }
    `,
    variables: ({ ownerId, year }) => ({ ownerId, year }),
    rowKeys: {
      'financialStatements.notes.blocks': [],
      'financialStatements.footnotes': ['marker'],
    },
  },
  {
    key: 'trial-balance',
    title: 'Trial balance',
    frequency: 'yearly',
    query: /* GraphQL */ `
      query ReplayTrialBalance($filters: BusinessTransactionsFilter) {
        businessTransactionsSumFromLedgerRecords(filters: $filters) {
          __typename
          ... on CommonError { message }
          ... on BusinessTransactionsSumFromLedgerRecordsSuccessfulResult {
            priorYearsResult ${AMOUNT}
            businessTransactionsSum {
              business { id name sortCode { key } }
              openingBalance ${AMOUNT}
              debit ${AMOUNT}
              credit ${AMOUNT}
              total ${AMOUNT}
              closingBalance ${AMOUNT}
              foreignCurrenciesSum {
                currency debit ${AMOUNT} credit ${AMOUNT} total ${AMOUNT}
              }
            }
          }
        }
      }
    `,
    variables: ({ ownerId, year }) => ({
      filters: {
        ownerIds: [ownerId],
        fromDate: `${year}-01-01`,
        toDate: `${year}-12-31`,
        includeOpeningBalances: true,
      },
    }),
    rowKeys: {
      'businessTransactionsSumFromLedgerRecords.businessTransactionsSum': ['business.id'],
      'businessTransactionsSumFromLedgerRecords.businessTransactionsSum.foreignCurrenciesSum': [
        'currency',
      ],
    },
  },
  {
    key: 'uniform-format',
    title: 'Uniform format export',
    frequency: 'yearly',
    query: /* GraphQL */ `
      query ReplayUniformFormat($fromDate: TimelessDate!, $toDate: TimelessDate!) {
        uniformFormat(fromDate: $fromDate, toDate: $toDate) {
          ini
          bkmvdata
          warnings
        }
      }
    `,
    variables: ({ year }) => ({ fromDate: `${year}-01-01`, toDate: `${year}-12-31` }),
    textFields: ['uniformFormat.ini', 'uniformFormat.bkmvdata'],
    prepare: data => {
      const files = (data as { uniformFormat?: { ini?: unknown; bkmvdata?: unknown } | null })
        ?.uniformFormat;
      if (!files || typeof files.ini !== 'string' || typeof files.bkmvdata !== 'string') {
        return data;
      }
      const primaryId = uniformPrimaryId(files.ini);
      return {
        uniformFormat: {
          ...files,
          ini: stabilizeUniformFormat(files.ini, primaryId),
          bkmvdata: stabilizeUniformFormat(files.bkmvdata, primaryId),
        },
      };
    },
  },
];

/** How the comparison reads this report's data. */
export function compareOptions(report: ReportDefinition) {
  return {
    rowKeys: report.rowKeys,
    lineFields: [...(report.textFields ?? []), ...(report.base64TextFields ?? [])],
  };
}

export function reportByKey(key: string): ReportDefinition | undefined {
  return REPORTS.find(report => report.key === key);
}

/** The reports `--reports` asks for, in the order they are defined. Unknown names are refused. */
export function selectReports(names: string | undefined): ReportDefinition[] {
  if (!names) {
    return REPORTS;
  }
  const wanted = names.split(',').map(name => name.trim());
  const unknown = wanted.filter(name => !reportByKey(name));
  if (unknown.length) {
    throw new Error(
      `Unknown report "${unknown.join('", "')}". Reports: ${REPORTS.map(r => r.key).join(', ')}.`,
    );
  }
  return REPORTS.filter(report => wanted.includes(report.key));
}

/** The months (`YYYY-MM`) and years a business is replayed for, from its first to its last. */
export function periodsBetween(
  first: string,
  last: string,
  limits: { fromYear: number | null; toYear: number | null },
): { years: number[]; months: { year: number; month: number }[] } {
  const [firstYear, firstMonth] = first.split('-').map(Number);
  const [lastYear, lastMonth] = last.split('-').map(Number);
  const years: number[] = [];
  const months: { year: number; month: number }[] = [];
  for (let year = firstYear; year <= lastYear; year += 1) {
    if ((limits.fromYear && year < limits.fromYear) || (limits.toYear && year > limits.toYear)) {
      continue;
    }
    years.push(year);
    const from = year === firstYear ? firstMonth : 1;
    const to = year === lastYear ? lastMonth : 12;
    for (let month = from; month <= to; month += 1) {
      months.push({ year, month });
    }
  }
  return { years, months };
}

export const periodLabel = (year: number, month?: number) =>
  month ? `${year}-${pad(month)}` : String(year);
