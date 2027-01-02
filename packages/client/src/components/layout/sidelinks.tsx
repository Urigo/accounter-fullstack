import type { JSX } from 'react';
import {
  ArrowDown01,
  ArrowLeftRight,
  ArrowRightLeft,
  BadgeDollarSign,
  Banknote,
  Book,
  BookOpenCheck,
  Bot,
  Briefcase,
  Cable,
  Calculator,
  CalendarCheck,
  CandlestickChart,
  ChartColumnDecreasing,
  ChartNoAxesCombined,
  CheckCheck,
  ClipboardCheck,
  DatabaseBackup,
  Download,
  Factory,
  FileChartColumn,
  FilePen,
  Files,
  FileSpreadsheet,
  FileStack,
  FileText,
  FolderTree,
  Gavel,
  HandCoins,
  IdCard,
  Landmark,
  ListChecks,
  MessagesSquare,
  ParkingMeter,
  Percent,
  PiggyBank,
  PlaneTakeoff,
  Puzzle,
  Receipt,
  ReceiptText,
  RectangleEllipsis,
  Rows4,
  Scale,
  Send,
  Settings2,
  ShieldUser,
  Signature,
  SlidersHorizontal,
  Tags,
  TrendingUp,
  UserRound,
  Users,
  WalletCards,
} from 'lucide-react';
import { t } from '../../i18n/index.js';
import type { WorkspaceFeatures } from '../../providers/user-context.js';
import { ROUTES } from '../../router/routes.js';

/** Identifies a link that opens a modal instead of navigating; the sidebars attach its `action` */
export type NavActionId = 'uniform-format-files';

export interface NavLink {
  title: string;
  label?: string;
  href?: string;
  icon: JSX.Element;
  action?: () => void;
  actionId?: NavActionId;
}

export interface SideLink extends NavLink {
  sub?: NavLink[];
}

/** The group that a business's optional links about its people join. */
const PEOPLE_GROUP = t('People');

/*
 * Groups are ordered by how often they are used: daily bookkeeping (charges, documents,
 * operations), then periodic filings and reports, then year-end work and master data.
 */
export const sidelinks: SideLink[] = [
  {
    title: t('Charges'),
    label: '',
    href: '',
    icon: <Receipt size={18} />,
    sub: [
      {
        title: t('All Charges'),
        label: '',
        href: ROUTES.CHARGES.ALL(),
        icon: <Receipt size={18} />,
      },
      {
        title: t('Missing Info Charges'),
        label: '',
        href: ROUTES.CHARGES.MISSING_INFO,
        icon: <RectangleEllipsis size={18} />,
      },
      {
        title: t('Charge Matching'),
        label: '',
        href: ROUTES.CHARGES.MATCHING,
        icon: <Puzzle size={18} />,
      },
      {
        title: t('Discussions'),
        label: '',
        href: ROUTES.CHARGES.DISCUSSIONS(),
        icon: <MessagesSquare size={18} />,
      },
      {
        title: t('Ledger Validation'),
        label: '',
        href: ROUTES.CHARGES.LEDGER_VALIDATION,
        icon: <BookOpenCheck size={18} />,
      },
    ],
  },
  {
    title: t('Documents'),
    label: '',
    href: '',
    icon: <Files size={18} />,
    sub: [
      {
        title: t('All Documents'),
        label: '',
        href: ROUTES.DOCUMENTS.ALL,
        icon: <Files size={18} />,
      },
      {
        title: t('Issue Document'),
        label: '',
        href: ROUTES.DOCUMENTS.ISSUE_DOCUMENT,
        icon: <FilePen size={18} />,
      },
      {
        title: t('Issue Monthly Documents'),
        label: '',
        href: ROUTES.DOCUMENTS.ISSUE_DOCUMENTS,
        icon: <FileStack size={18} />,
      },
      {
        title: t('Receipts to Issue'),
        label: '',
        href: ROUTES.DOCUMENTS.RECEIPTS_TO_ISSUE(),
        icon: <ReceiptText size={18} />,
      },
    ],
  },
  {
    title: t('Operations'),
    label: '',
    href: '',
    icon: <Briefcase size={18} />,
    sub: [
      {
        title: t('Bank Deposits'),
        label: '',
        href: ROUTES.BANK_DEPOSITS.ALL,
        icon: <PiggyBank size={18} />,
      },
      {
        title: t('Business Trips'),
        label: '',
        href: ROUTES.BUSINESS_TRIPS.ALL,
        icon: <PlaneTakeoff size={18} />,
      },
      {
        title: t('Securities'),
        label: '',
        href: ROUTES.SECURITIES,
        icon: <CandlestickChart size={18} />,
      },
      {
        title: t('Securities Year-End Prices'),
        label: '',
        href: ROUTES.SECURITIES_YEAR_END_PRICES(),
        icon: <CalendarCheck size={18} />,
      },
    ],
  },
  {
    title: PEOPLE_GROUP,
    label: '',
    href: '',
    icon: <Users size={18} />,
    sub: [
      {
        title: t('Workers'),
        label: '',
        href: ROUTES.WORKERS.ALL,
        icon: <IdCard size={18} />,
      },
      {
        title: t('Payroll'),
        label: '',
        href: ROUTES.PAYROLL.ROOT,
        icon: <Calculator size={18} />,
      },
      {
        title: t('Pensions'),
        label: '',
        href: ROUTES.PENSIONS(),
        icon: <PiggyBank size={18} />,
      },
      {
        title: t('Payroll Audit'),
        label: '',
        href: ROUTES.PAYROLL.AUDIT(),
        icon: <ClipboardCheck size={18} />,
      },
      {
        title: t('Salaries'),
        label: '',
        href: ROUTES.SALARIES,
        icon: <BadgeDollarSign size={18} />,
      },
      {
        title: t('My Payroll'),
        label: '',
        href: ROUTES.MY_PAYROLL,
        icon: <UserRound size={18} />,
      },
    ],
  },
  {
    title: t('Tax & Filings'),
    label: '',
    href: '',
    icon: <Landmark size={18} />,
    sub: [
      {
        title: t('Authorities'),
        label: '',
        href: ROUTES.REPORTS.AUTHORITIES,
        icon: <Scale size={18} />,
      },
      {
        title: t('VAT Monthly Report'),
        label: '',
        href: ROUTES.REPORTS.VAT_MONTHLY,
        icon: <FileSpreadsheet size={18} />,
      },
      {
        title: t('Tax Report'),
        label: '',
        href: ROUTES.REPORTS.TAX(),
        icon: <ParkingMeter size={18} />,
      },
      {
        title: t('Corporate Tax Ruling Compliance Report'),
        label: '',
        href: ROUTES.REPORTS.CORPORATE_TAX_RULING_COMPLIANCE(),
        icon: <Gavel size={18} />,
      },
      {
        title: t('Shaam 6111 Report'),
        label: '',
        href: ROUTES.REPORTS.SHAAM_6111,
        icon: <FileText size={18} />,
      },
      {
        title: t('Form 1214 Report'),
        label: '',
        href: ROUTES.REPORTS.FORM_1214(),
        icon: <FileText size={18} />,
      },
      {
        title: t('Forms 1322 and 1325'),
        label: '',
        href: ROUTES.REPORTS.FORMS_1322(),
        icon: <FileText size={18} />,
      },
      {
        title: t('Form 1323'),
        label: '',
        href: ROUTES.REPORTS.FORM_1323(),
        icon: <FileText size={18} />,
      },
      {
        title: t('Form 1344 Report'),
        label: '',
        href: ROUTES.REPORTS.FORM_1344(),
        icon: <FileText size={18} />,
      },
      {
        title: t('Form 901A Report'),
        label: '',
        href: ROUTES.REPORTS.FORM_901A(),
        icon: <FileText size={18} />,
      },
      {
        title: t('Form 973 Report'),
        label: '',
        href: ROUTES.REPORTS.FORM_973(),
        icon: <FileText size={18} />,
      },
      {
        title: t('Financial Statements'),
        label: '',
        href: ROUTES.REPORTS.FINANCIAL_STATEMENTS(),
        icon: <FileText size={18} />,
      },
      {
        title: t('IRS Codes Report'),
        label: '',
        href: ROUTES.REPORTS.IRS_CODES,
        icon: <FileText size={18} />,
      },
      {
        title: t('Securities Semi-Annual Report'),
        label: '',
        href: ROUTES.REPORTS.SECURITIES_SEMI_ANNUAL,
        icon: <FileChartColumn size={18} />,
      },
      {
        title: t('Generate Uniform Files'),
        label: '',
        icon: <Download size={18} />,
        actionId: 'uniform-format-files',
      },
      {
        title: t('Backup'),
        label: '',
        href: ROUTES.BACKUP,
        icon: <DatabaseBackup size={18} />,
      },
      {
        title: t('CPI Linkage Calculator'),
        label: '',
        href: ROUTES.REPORTS.CPI_CALCULATOR,
        icon: <Percent size={18} />,
      },
    ],
  },
  {
    title: t('Reports'),
    label: '',
    href: '',
    icon: <ReceiptText size={18} />,
    sub: [
      {
        title: t('Profit and Loss Report'),
        label: '',
        href: ROUTES.REPORTS.PROFIT_AND_LOSS(),
        icon: <HandCoins size={18} />,
      },
      {
        title: t('Trial Balance Report'),
        label: '',
        href: ROUTES.REPORTS.TRIAL_BALANCE(),
        icon: <Scale size={18} />,
      },
      {
        title: t('Yearly Ledger Report'),
        label: '',
        href: ROUTES.REPORTS.YEARLY_LEDGER,
        icon: <Rows4 size={18} />,
      },
      {
        title: t('Business Ledger'),
        label: '',
        href: ROUTES.BUSINESSES.LEDGER,
        icon: <ArrowLeftRight size={18} />,
      },
      {
        title: t('Transactions Balance'),
        label: '',
        href: ROUTES.REPORTS.BALANCE,
        icon: <ChartNoAxesCombined size={18} />,
      },
      {
        title: t('Depreciation Report'),
        label: '',
        href: ROUTES.REPORTS.DEPRECIATION(),
        icon: <ChartColumnDecreasing size={18} />,
      },
      {
        title: t('Annual Revenue Report'),
        label: '',
        href: ROUTES.REPORTS.ANNUAL_REVENUE,
        icon: <TrendingUp size={18} />,
      },
      {
        title: t('Dynamic Report'),
        label: '',
        href: ROUTES.REPORTS.DYNAMIC_REPORT(),
        icon: <SlidersHorizontal size={18} />,
      },
    ],
  },
  {
    title: t('Year-End Closing'),
    label: '',
    href: '',
    icon: <ListChecks size={18} />,
    sub: [
      {
        title: t('Annual Audit'),
        label: '',
        href: ROUTES.WORKFLOWS.ANNUAL_AUDIT(),
        icon: <ListChecks size={18} />,
      },
      {
        title: t('Validate Reports'),
        label: '',
        href: ROUTES.REPORTS.VALIDATE_REPORTS,
        icon: <CheckCheck size={18} />,
      },
      {
        title: t('Accountant Approvals'),
        label: '',
        href: ROUTES.ACCOUNTANT_APPROVALS,
        icon: <Calculator size={18} />,
      },
    ],
  },
  {
    title: t('Master Data'),
    label: '',
    href: '',
    icon: <IdCard size={18} />,
    sub: [
      {
        title: t('Businesses'),
        label: '',
        href: ROUTES.BUSINESSES.ALL,
        icon: <Factory size={18} />,
      },
      {
        title: t('Contracts'),
        label: '',
        href: ROUTES.BUSINESSES.CONTRACTS,
        icon: <Signature size={18} />,
      },
      {
        title: t('Transfer Beneficiaries'),
        label: '',
        href: ROUTES.BUSINESSES.TRANSFER_BENEFICIARIES,
        icon: <Send size={18} />,
      },
      {
        title: t('Tax Categories'),
        label: '',
        href: ROUTES.TAX_CATEGORIES.ALL,
        icon: <ArrowDown01 size={18} />,
      },
      {
        title: t('Sort Codes'),
        label: '',
        href: ROUTES.SORT_CODES,
        icon: <Book size={18} />,
      },
      {
        title: t('Classification'),
        label: '',
        href: ROUTES.CLASSIFICATION,
        icon: <FolderTree size={18} />,
      },
      {
        title: t('Tags'),
        label: '',
        href: ROUTES.TAGS,
        icon: <Tags size={18} />,
      },
    ],
  },
];

/** Platform operators only: every tenant, and onboarding new ones. */
export const superAdminSidelink: SideLink = {
  title: t('Super Admin'),
  label: '',
  href: ROUTES.ADMIN.DASHBOARD,
  icon: <ShieldUser size={18} />,
};

const myPayrollSidelink: SideLink = {
  title: t('My Payroll'),
  label: '',
  href: ROUTES.MY_PAYROLL,
  icon: <UserRound size={18} />,
};

const myExpensesSidelink: SideLink = {
  title: t('My Expenses'),
  label: '',
  href: ROUTES.MY_EXPENSES,
  icon: <WalletCards size={18} />,
};

const employeeExpensesSidelink: SideLink = {
  title: t('Employee Expenses'),
  label: '',
  href: ROUTES.EXPENSES.ROOT,
  icon: <WalletCards size={18} />,
};

/** A business that keeps its books in NetSuite. */
const netSuiteSidelink: SideLink = {
  title: 'NetSuite',
  label: '',
  href: '',
  icon: <Cable size={18} />,
  sub: [
    {
      title: t('Expenses and Trips'),
      label: '',
      href: ROUTES.NETSUITE.ROOT,
      icon: <ArrowRightLeft size={18} />,
    },
    {
      title: t('Travel Report'),
      label: '',
      href: ROUTES.NETSUITE.TRAVEL_REPORT,
      icon: <PlaneTakeoff size={18} />,
    },
    {
      title: t('Pay Open Bills'),
      label: '',
      href: ROUTES.NETSUITE.PAYMENTS,
      icon: <Banknote size={18} />,
    },
    {
      title: t('Bank Feed'),
      label: '',
      href: ROUTES.NETSUITE.BANK_FEED,
      icon: <Landmark size={18} />,
    },
    {
      title: t('NetSuite Settings'),
      label: '',
      href: ROUTES.NETSUITE.SETTINGS,
      icon: <Settings2 size={18} />,
    },
  ],
};

/** An employee's whole sidebar: their own payroll and expenses, whichever they have. */
function employeeSidelinks(features: WorkspaceFeatures | undefined): SideLink[] {
  if (!features?.myExpenses) {
    return [myPayrollSidelink];
  }
  return features.myPayroll ? [myPayrollSidelink, myExpensesSidelink] : [myExpensesSidelink];
}

/** The links everyone has, with those of the optional parts the business uses in their places. */
export function sidelinksWith(features: WorkspaceFeatures | undefined): SideLink[] {
  const ofPeople = [
    ...(features?.employeeExpenses ? [employeeExpensesSidelink] : []),
    ...(features?.myExpenses ? [myExpensesSidelink] : []),
  ];
  if (ofPeople.length === 0 && !features?.netSuite) {
    return sidelinks;
  }
  return sidelinks.flatMap(link => {
    if (link.title !== PEOPLE_GROUP) {
      return [link];
    }
    const people = { ...link, sub: [...(link.sub ?? []), ...ofPeople] };
    return features?.netSuite ? [people, netSuiteSidelink] : [people];
  });
}

/** Platform operators only: the feedback agents sent through the API. */
export const agentFeedbackSidelink: SideLink = {
  title: t('Agent Feedback'),
  label: '',
  href: ROUTES.ADMIN.AGENT_FEEDBACK,
  icon: <Bot size={18} />,
};

/** The badge for a count of new feedback: nothing at zero, `200+` at the server's read limit. */
export function newFeedbackLabel(count: number | null | undefined, limit: number): string {
  if (!count) {
    return '';
  }
  return count >= limit ? `${limit}+` : String(count);
}

/**
 * The sidebar's links for this viewer: {@link sidelinks} and the optional parts the business uses,
 * plus the super-admin dashboard and the agent feedback page for a super-admin, the latter labelled
 * with `agentFeedbackLabel` (the count of new notes), or only what is their own for an employee of
 * the business. Hiding a link is cosmetic; the server refuses its data to anyone else.
 */
export function sidelinksFor(
  viewer: { isSuperAdmin?: boolean } | null | undefined,
  agentFeedbackLabel = '',
  role?: string,
  features?: WorkspaceFeatures,
): SideLink[] {
  if (!viewer?.isSuperAdmin) {
    return role === 'employee' ? employeeSidelinks(features) : sidelinksWith(features);
  }
  return [
    ...sidelinksWith(features),
    superAdminSidelink,
    agentFeedbackLabel
      ? { ...agentFeedbackSidelink, label: agentFeedbackLabel }
      : agentFeedbackSidelink,
  ];
}
