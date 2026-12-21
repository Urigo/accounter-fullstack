import { useMemo, type ReactElement, type ReactNode } from 'react';
import { useQuery } from 'urql';
import { ROUTES } from '@/router/routes.js';
import {
  YearEndChargesContextDocument,
  YearEndRevaluedTaxCategoriesDocument,
  type SecuritiesTaxCategoryKey,
  type YearEndChargesContextQuery,
  type YearEndRevaluedTaxCategoriesQuery,
} from '../../gql/graphql.js';
import { SECURITIES_TAX_CATEGORY_LABELS } from './securities-tax-category-dialog.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query YearEndChargesContext($ownerId: UUID) {
    adminContext(ownerId: $ownerId) {
      id
      defaultLocalCurrency
      taxBusiness {
        id
        name
      }
      taxExpensesTaxCategory {
        id
        name
      }
      exchangeRateRevaluationTaxCategory {
        id
        name
      }
      fineTaxCategory {
        id
        name
      }
      untaxableGiftsTaxCategory {
        id
        name
      }
      salaryExcessExpensesTaxCategory {
        id
        name
      }
      accumulatedDepreciationTaxCategory {
        id
        name
      }
      rndDepreciationExpensesTaxCategory {
        id
        name
      }
      gnmDepreciationExpensesTaxCategory {
        id
        name
      }
      marketingDepreciationExpensesTaxCategory {
        id
        name
      }
      depreciationDisposalGainTaxCategory {
        id
        name
      }
      depreciationDisposalLossTaxCategory {
        id
        name
      }
      bankDepositBusiness {
        id
        name
      }
      bankDepositInterestIncomeTaxCategory {
        id
        name
      }
      recoveryReserveTaxCategory {
        id
        name
      }
      recoveryReserveExpensesTaxCategory {
        id
        name
      }
      vacationReserveTaxCategory {
        id
        name
      }
      vacationReserveExpensesTaxCategory {
        id
        name
      }
      securitiesContext {
        id
        taxCategories {
          id
          key
          taxCategory {
            id
            name
          }
        }
      }
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query YearEndRevaluedTaxCategories {
    taxCategories {
      id
      ownerId
      name
      revalueAtYearEnd
    }
  }
`;

type AdminContext = YearEndChargesContextQuery['adminContext'];

/** A tax category or business by id and name */
type EntityRef = { id: string; name: string };

/**
 * The entity in a role: the entity, `null` when the business has not set the role, or `undefined`
 * while it is unknown (the context is loading or failed to load)
 */
type RoleEntity = EntityRef | null | undefined;

/** What an explanation is built from */
export interface ExplanationContext {
  ownerId: string;
  year: number;
  /** The business's admin context; undefined while loading or when it failed to load */
  adminContext?: AdminContext;
}

/** A tax category or business the charge books to, and what it does there */
interface AccountRole {
  /** The role's name, shown when the entity is unknown or not set */
  role: string;
  entity: RoleEntity;
  kind: 'taxCategory' | 'business';
  /** What the entity does in the charge */
  usage: string;
  /**
   * The charge's own tax category: the server picks the calculation the charge's ledger runs by it
   * (`financial-ledger-generation.resolver.ts`), and `identifyYearEndCharge` recognises the charge
   * by it
   */
  identifiesCharge?: boolean;
}

interface RelatedLink {
  label: string;
  href: string;
}

/** Everything a charge's section shows */
export interface ChargeExplanation {
  /** What the charge books, in one sentence */
  description: string;
  /** How the server computes the charge's ledger, step by step */
  logic: ReactNode[];
  /** The tax categories and businesses the charge books to */
  accounts: AccountRole[];
  /** A further entry of the list, such as the tax categories revalued at year end */
  extraAccounts?: ReactNode;
  /** Screens with the charge's inputs or results */
  related: RelatedLink[];
}

/** The tax category set for a securities key, or null when none is */
function securitiesTaxCategory(
  adminContext: AdminContext | undefined,
  key: SecuritiesTaxCategoryKey,
): RoleEntity {
  if (!adminContext) {
    return undefined;
  }
  return (
    adminContext.securitiesContext.taxCategories.find(assignment => assignment.key === key)
      ?.taxCategory ?? null
  );
}

export type ExplainedChargeKey =
  | 'revaluationCharge'
  | 'taxExpensesCharge'
  | 'depreciationCharge'
  | 'recoveryReserveCharge'
  | 'vacationReserveCharge'
  | 'bankDepositsRevaluationCharge'
  | 'securitiesFairValueCharge';

/**
 * How each year-end charge is computed. Mirrors the ledger generators in
 * `packages/server/src/modules/ledger/resolvers/ledger-generation/financial-ledger-generation/`
 * and the tax categories `financial-ledger-generation.resolver.ts` routes each charge by: keep the
 * two in step when the logic changes.
 */
export const CHARGE_EXPLANATIONS: Record<
  ExplainedChargeKey,
  (context: ExplanationContext) => ChargeExplanation
> = {
  revaluationCharge: ({ adminContext, ownerId }) => {
    const localCurrency = adminContext?.defaultLocalCurrency ?? 'local currency';
    return {
      description:
        'Revalues foreign-currency balances to the exchange rate of 31/12, booking the exchange differences as financing income or expense.',
      logic: [
        `Covers every financial account of the business held in a currency other than ${localCurrency}, and every tax category marked "revalue at year end", in each foreign currency it holds a balance in (credits and deposits held with suppliers, for example).`,
        `Takes each one's cumulative ledger balance up to 31/12, both in ${localCurrency} and in the foreign currency. Earlier years' revaluations are part of that balance, so only this year's change is booked; a revaluation already dated 31/12 is left out, so regenerating the charge does not count it twice.`,
        'The gap between the carried local balance and the foreign balance at the 31/12 rate is one entry between the account and the exchange revaluation tax category. Gaps below 0.005 are skipped.',
        "The foreign securities account's tax categories, Long-Term Investments included, are revalued against the securities exchange revaluation tax category instead: the currency revaluation of investments, and its reversal in a later year, is left out of taxable income. Until that tax category is set in the securities settings they stay on the general one, and the charge reports it.",
        'An account currency with no exchange rate on 31/12 fails the whole charge. A currency held only by a tax category marked "revalue at year end" is reported on that tax category, which is skipped, and the rest are still revalued.',
      ],
      accounts: [
        {
          role: 'Exchange revaluation',
          entity: adminContext?.exchangeRateRevaluationTaxCategory,
          kind: 'taxCategory',
          usage:
            "the other side of every entry but the securities accounts': income when a balance rose, expense when it fell",
          identifiesCharge: true,
        },
        {
          role: SECURITIES_TAX_CATEGORY_LABELS.FOREIGN_SECURITIES_EXCHANGE_REVALUATION,
          entity: securitiesTaxCategory(adminContext, 'FOREIGN_SECURITIES_EXCHANGE_REVALUATION'),
          kind: 'taxCategory',
          usage: "the other side of the securities accounts' entries; left out of taxable income",
        },
      ],
      extraAccounts: <RevaluedTaxCategories ownerId={ownerId} />,
      related: [
        {
          label: 'Financial accounts',
          href: ROUTES.BUSINESSES.DETAIL_TAB(ownerId, 'accounts'),
        },
        { label: 'Tax categories', href: ROUTES.TAX_CATEGORIES.ALL },
      ],
    };
  },

  taxExpensesCharge: ({ adminContext, year }) => ({
    description: `Books the current corporate income tax expense of ${year}, owed to the tax authority.`,
    logic: [
      `Starts from the profit before tax of ${year}, as in the profit and loss report, from the ledger records dated in the year.`,
      'Adds back what is not deductible: fines, untaxable gifts, excess business trip expenses, excess salary expenses, reserves (sort code 931), non-taxable linkage differences, and the unrealized gain or loss of the securities fair value charge (securities are taxed when sold).',
      `Replaces the R&D expenses of ${year} with a third of the R&D expenses of ${year - 2} to ${year}: R&D is deducted over three years.`,
      `Taxes sort code 991 income, such as capital gains on fixed assets, at the regular rate, and the rest at the tax rate of ${year}, which is the preferred rate when the business is under a tax incentive regime.`,
      'Debits the tax expenses tax category and credits the tax authority on 31/12. A loss year books no tax: the loss is carried forward. The tax report shows the same calculation line by line.',
    ],
    accounts: [
      {
        role: 'Tax expenses',
        entity: adminContext?.taxExpensesTaxCategory,
        kind: 'taxCategory',
        usage: 'debited with the tax',
        identifiesCharge: true,
      },
      {
        role: 'Tax authority',
        entity: adminContext?.taxBusiness,
        kind: 'business',
        usage: 'credited with the tax owed',
      },
      {
        role: 'Fines',
        entity: adminContext?.fineTaxCategory,
        kind: 'taxCategory',
        usage: 'added back to taxable income',
      },
      {
        role: 'Untaxable gifts',
        entity: adminContext?.untaxableGiftsTaxCategory,
        kind: 'taxCategory',
        usage: 'added back to taxable income',
      },
      {
        role: 'Excess salary expenses',
        entity: adminContext?.salaryExcessExpensesTaxCategory,
        kind: 'taxCategory',
        usage: 'added back to taxable income',
      },
    ],
    related: [
      { label: `Tax report ${year}`, href: ROUTES.REPORTS.TAX(year) },
      { label: `Profit and loss ${year}`, href: ROUTES.REPORTS.PROFIT_AND_LOSS(year) },
    ],
  }),

  securitiesFairValueCharge: ({ adminContext, ownerId, year }) => ({
    description:
      'Measures marketable securities at their fair value on 31/12 for the annual reports, and reverses the entries on 1/1 of the next year.',
    logic: [
      'Covers each Marketable (tradable) security the business holds on 31/12. Long-term investments are not revalued.',
      `Compares each holding's value on 31/12 with its FIFO cost. The price is the one set on the year-end prices screen for ${year}, else the bank's market price on or before 31/12, else the EODHD close of the last trading day on or before 31/12.`,
      'Books the unrealized gain or loss between the fair value adjustment tax category and the unrealized gain or loss tax category.',
      `Reverses every entry on 1/1/${year + 1}, so later calculations keep working on cost. The gain or loss is left out of taxable income: securities are taxed when sold.`,
      'The step requires this charge once the fair value adjustment tax category is set. Generating it is refused until all three tax categories are set in the securities settings.',
    ],
    accounts: [
      {
        role: SECURITIES_TAX_CATEGORY_LABELS.FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT,
        entity: securitiesTaxCategory(adminContext, 'FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT'),
        kind: 'taxCategory',
        usage: 'the balance sheet side: carries the holdings from cost to fair value',
        identifiesCharge: true,
      },
      {
        role: SECURITIES_TAX_CATEGORY_LABELS.FOREIGN_SECURITIES_FAIR_VALUE_GAIN,
        entity: securitiesTaxCategory(adminContext, 'FOREIGN_SECURITIES_FAIR_VALUE_GAIN'),
        kind: 'taxCategory',
        usage: 'credited with a gain; left out of taxable income',
      },
      {
        role: SECURITIES_TAX_CATEGORY_LABELS.FOREIGN_SECURITIES_FAIR_VALUE_LOSS,
        entity: securitiesTaxCategory(adminContext, 'FOREIGN_SECURITIES_FAIR_VALUE_LOSS'),
        kind: 'taxCategory',
        usage: 'debited with a loss; left out of taxable income',
      },
    ],
    related: [
      { label: `Year-end prices ${year}`, href: ROUTES.SECURITIES_YEAR_END_PRICES(year) },
      { label: 'Securities', href: ROUTES.SECURITIES },
      { label: 'Securities settings', href: ROUTES.BUSINESSES.DETAIL_TAB(ownerId, 'admin') },
    ],
  }),

  bankDepositsRevaluationCharge: ({ adminContext, year }) => {
    const localCurrency = adminContext?.defaultLocalCurrency ?? 'local currency';
    return {
      description:
        'Revalues the principal of foreign-currency bank deposits to the exchange rate of 31/12.',
      logic: [
        `Covers each bank deposit of the business held in a currency other than ${localCurrency}.`,
        `Uses the timeline the deposit charges are booked with: the carried principal is revalued from its last event (a deposit, a withdrawal, or the end of ${year - 1}) to the 31/12 rate.`,
        'Books the difference between the bank deposits business and the exchange revaluation tax category: the deposit is debited when its value rose and credited when it fell. Differences below 0.005 are skipped.',
        'A deposit whose timeline cannot be built is reported and skipped; the others are still revalued.',
      ],
      accounts: [
        {
          role: 'Bank deposit interest income',
          entity: adminContext?.bankDepositInterestIncomeTaxCategory,
          kind: 'taxCategory',
          usage: 'the tax category the charge is generated with; no entry is booked to it',
          identifiesCharge: true,
        },
        {
          role: 'Bank deposits',
          entity: adminContext?.bankDepositBusiness,
          kind: 'business',
          usage: 'holds the deposits: debited or credited with the revaluation',
        },
        {
          role: 'Exchange revaluation',
          entity: adminContext?.exchangeRateRevaluationTaxCategory,
          kind: 'taxCategory',
          usage: 'the other side of every entry',
        },
      ],
      related: [{ label: 'Bank deposits', href: ROUTES.BANK_DEPOSITS.ALL }],
    };
  },

  depreciationCharge: ({ adminContext, ownerId, year }) => ({
    description: `Books the depreciation of fixed assets for ${year}, split by department.`,
    logic: [
      `Computes each depreciation record's depreciation for ${year} from its cost, its category's rate, its activation date and its disposals. Assets that are fully depreciated, disposed of or in a 0% category add nothing.`,
      "Debits each department's depreciation expenses tax category (R&D, general and management, marketing) with its total, and credits the accumulated depreciation tax category with the sum, on 31/12.",
      `Also books the write-offs and other disposals of ${year} that have no charge of their own, with their gain or loss.`,
    ],
    accounts: [
      {
        role: 'Accumulated depreciation',
        entity: adminContext?.accumulatedDepreciationTaxCategory,
        kind: 'taxCategory',
        usage: 'credited with the total',
        identifiesCharge: true,
      },
      {
        role: 'R&D depreciation expenses',
        entity: adminContext?.rndDepreciationExpensesTaxCategory,
        kind: 'taxCategory',
        usage: 'debited with the R&D assets',
      },
      {
        role: 'General and management depreciation expenses',
        entity: adminContext?.gnmDepreciationExpensesTaxCategory,
        kind: 'taxCategory',
        usage: 'debited with the general and management assets',
      },
      {
        role: 'Marketing depreciation expenses',
        entity: adminContext?.marketingDepreciationExpensesTaxCategory,
        kind: 'taxCategory',
        usage: 'debited with the marketing assets',
      },
      {
        role: 'Depreciation disposal gain',
        entity: adminContext?.depreciationDisposalGainTaxCategory,
        kind: 'taxCategory',
        usage: 'gain on a disposal booked here',
      },
      {
        role: 'Depreciation disposal loss',
        entity: adminContext?.depreciationDisposalLossTaxCategory,
        kind: 'taxCategory',
        usage: 'loss on a disposal booked here',
      },
    ],
    related: [
      { label: 'Depreciation report', href: ROUTES.REPORTS.DEPRECIATION() },
      { label: 'Depreciation settings', href: ROUTES.BUSINESSES.DETAIL_TAB(ownerId, 'admin') },
    ],
  }),

  recoveryReserveCharge: ({ adminContext, year }) => ({
    description:
      "Adjusts the provision for employees' recovery pay (dmei havra'a) earned but not yet paid.",
    logic: [
      `Covers employees still employed after 31/12/${year}, from all their salary records up to December ${year}.`,
      'Every monthly salary record earns a twelfth of the yearly recovery days for the seniority (5 days in the first year, 6 in the 2nd and 3rd, 7 in the 4th to 10th, 8 in the 11th to 15th, 9 in the 16th to 19th, 10 from the 20th), times the job percentage (or hours over average monthly hours), times the recovery day value in force. The anniversary month is split between the two seniority levels.',
      'Subtracts the recovery pay already paid on the payslips, giving the reserve owed at year end.',
      'Books only the change from the reserve already in the ledger before 31/12: an increase debits the recovery reserve expenses and credits the reserve, a decrease does the reverse.',
    ],
    accounts: [
      {
        role: 'Recovery reserve',
        entity: adminContext?.recoveryReserveTaxCategory,
        kind: 'taxCategory',
        usage: 'the provision: credited when it grows',
        identifiesCharge: true,
      },
      {
        role: 'Recovery reserve expenses',
        entity: adminContext?.recoveryReserveExpensesTaxCategory,
        kind: 'taxCategory',
        usage: 'debited when the provision grows',
      },
    ],
    related: [
      { label: 'Salaries', href: ROUTES.SALARIES },
      { label: 'Workers', href: ROUTES.WORKERS.ALL },
    ],
  }),

  vacationReserveCharge: ({ adminContext, year }) => ({
    description: "Adjusts the provision for employees' unused vacation days.",
    logic: [
      `Covers employees still employed after 31/12/${year}, from all their salary records up to December ${year}.`,
      'Walks each vacation balance forward to 31/12 from the latest known balance (a payslip balance, an opening balance or the start of work), adding the statutory accrual by seniority and job share and subtracting the days taken and redeemed.',
      `Values the days at a full-time day's wage, checked against the December ${year} salary record: the regular monthly pay (base salary and global overtime) over the job share and the month's working days (21.67 for a 5-day week, 25 for a 6-day week, unless set), or for hourly staff the higher of the 3-month and 12-month average hourly pay times a full day.`,
      "When the business turns them on in its admin context, adds the employer's costs on that pay (Bituach Leumi, pension, severance under section 14, training fund), from each employee's December record or a flat rate; otherwise the reserve is the vacation pay alone.",
      'Books only the change from the reserve already in the ledger before 31/12: an increase debits the vacation reserve expenses and credits the reserve, a decrease does the reverse.',
    ],
    accounts: [
      {
        role: 'Vacation reserve',
        entity: adminContext?.vacationReserveTaxCategory,
        kind: 'taxCategory',
        usage: 'the provision: credited when it grows',
        identifiesCharge: true,
      },
      {
        role: 'Vacation reserve expenses',
        entity: adminContext?.vacationReserveExpensesTaxCategory,
        kind: 'taxCategory',
        usage: 'debited when the provision grows',
      },
    ],
    related: [
      { label: 'Salaries', href: ROUTES.SALARIES },
      { label: 'Workers', href: ROUTES.WORKERS.ALL },
    ],
  }),
};

/** The business's tax categories marked "revalue at year end", by name */
function getRevaluedTaxCategories(
  data: YearEndRevaluedTaxCategoriesQuery | undefined,
  ownerId: string,
): EntityRef[] | undefined {
  return data?.taxCategories
    .filter(taxCategory => taxCategory.revalueAtYearEnd && taxCategory.ownerId === ownerId)
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function EntityLink({
  entity,
  kind,
  role,
}: {
  entity: RoleEntity;
  kind: AccountRole['kind'];
  role: string;
}): ReactElement {
  if (entity === undefined) {
    return <span className="font-medium">{role}</span>;
  }
  if (entity === null) {
    return (
      <span className="font-medium text-orange-700">
        {role} <span className="font-normal">(not set)</span>
      </span>
    );
  }
  const href =
    kind === 'taxCategory'
      ? ROUTES.TAX_CATEGORIES.DETAIL(entity.id)
      : ROUTES.BUSINESSES.DETAIL(entity.id);
  return (
    <a href={href} className="font-medium text-blue-700 hover:underline" title={role}>
      {entity.name}
    </a>
  );
}

const REVALUED_TAX_CATEGORIES_TITLE = 'Tax categories marked "revalue at year end"';

/**
 * The business's tax categories marked "revalue at year end". It reads every tax category, so it
 * loads only once a revaluation charge's details are shown.
 */
function RevaluedTaxCategories({ ownerId }: { ownerId: string }): ReactElement {
  const [{ data, fetching, error }] = useQuery({ query: YearEndRevaluedTaxCategoriesDocument });
  const taxCategories = getRevaluedTaxCategories(data, ownerId);

  let content: ReactNode;
  if (taxCategories) {
    content =
      taxCategories.length === 0
        ? 'none: only the financial accounts are revalued'
        : taxCategories.map((taxCategory, index) => (
            <span key={taxCategory.id}>
              {index > 0 ? ', ' : null}
              <EntityLink
                entity={taxCategory}
                kind="taxCategory"
                role={REVALUED_TAX_CATEGORIES_TITLE}
              />
            </span>
          ));
  } else if (fetching) {
    content = 'loading…';
  } else if (error) {
    content = 'could not be loaded';
  } else {
    content = null;
  }

  return (
    <li>
      {REVALUED_TAX_CATEGORIES_TITLE}: {content}
    </li>
  );
}

/** A charge's explanation: what it books, how it is computed, where it books to */
export function ChargeExplanationSection({
  explanation,
  className = 'pl-6',
}: {
  explanation: ChargeExplanation;
  /** Extra classes for the section, such as its indentation (default `pl-6`) */
  className?: string;
}): ReactElement {
  const { accounts, description, extraAccounts, logic, related } = explanation;
  return (
    <div className={`space-y-2 text-xs text-muted-foreground ${className}`}>
      <p className="text-sm">{description}</p>

      <div>
        <p className="font-medium text-foreground">How it is calculated</p>
        <ul className="list-disc pl-4 space-y-0.5">
          {logic.map((step, index) => (
            <li key={index}>{step}</li>
          ))}
        </ul>
      </div>

      <div>
        <p className="font-medium text-foreground">Tax categories and businesses</p>
        <ul className="list-disc pl-4 space-y-0.5">
          {accounts.map(account => (
            <li key={account.role}>
              {account.entity ? <span>{account.role}: </span> : null}
              <EntityLink entity={account.entity} kind={account.kind} role={account.role} />
              {' — '}
              {account.usage}
              {account.identifiesCharge
                ? ". The charge's own tax category: it decides which calculation the ledger runs"
                : ''}
            </li>
          ))}
          {extraAccounts}
        </ul>
      </div>

      {related.length > 0 ? (
        <p>
          <span className="font-medium text-foreground">Related: </span>
          {related.map((link, index) => (
            <span key={link.href}>
              {index > 0 ? ' · ' : null}
              <a href={link.href} className="text-blue-700 hover:underline">
                {link.label}
              </a>
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}

/** What each year-end charge is called */
export const YEAR_END_CHARGE_LABELS: Record<ExplainedChargeKey, string> = {
  revaluationCharge: 'Revaluation Charge',
  taxExpensesCharge: 'Tax Expenses Charge',
  securitiesFairValueCharge: 'Securities Fair Value Charge',
  bankDepositsRevaluationCharge: 'Bank Deposits Revaluation Charge',
  depreciationCharge: 'Depreciation Charge',
  recoveryReserveCharge: 'Recovery Reserve Charge',
  vacationReserveCharge: 'Vacation Reserve Charge',
};

/**
 * The year-end charges in the order the server matches a financial charge's tax category to its
 * calculation (`financial-ledger-generation.resolver.ts`): the securities fair value adjustment
 * first, then the rest
 */
const YEAR_END_CHARGES_BY_ROUTING_ORDER: ExplainedChargeKey[] = [
  'securitiesFairValueCharge',
  'revaluationCharge',
  'taxExpensesCharge',
  'depreciationCharge',
  'recoveryReserveCharge',
  'vacationReserveCharge',
  'bankDepositsRevaluationCharge',
];

/**
 * Which year-end charge a financial charge is, by its own tax category: the one whose
 * calculation the server runs for it. Null for any other financial charge (a manual balance
 * entry, for example) or while the admin context is unknown.
 */
export function identifyYearEndCharge(
  taxCategoryId: string | null | undefined,
  adminContext: AdminContext | undefined,
): ExplainedChargeKey | null {
  if (!taxCategoryId || !adminContext) {
    return null;
  }
  const context: ExplanationContext = { ownerId: '', year: 0, adminContext };
  return (
    YEAR_END_CHARGES_BY_ROUTING_ORDER.find(key =>
      CHARGE_EXPLANATIONS[key](context).accounts.some(
        account => account.identifiesCharge && account.entity?.id === taxCategoryId,
      ),
    ) ?? null
  );
}

/** The admin context the explanations name the tax categories and businesses from */
export function useYearEndChargesContext(ownerId: string | undefined): {
  adminContext: AdminContext | undefined;
  fetching: boolean;
} {
  const [{ data, fetching }] = useQuery({
    query: YearEndChargesContextDocument,
    variables: { ownerId },
    pause: !ownerId,
  });
  return useMemo(() => ({ adminContext: data?.adminContext, fetching }), [data, fetching]);
}
