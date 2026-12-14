import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, PlusCircle } from 'lucide-react';
import { useQuery } from 'urql';
import {
  FinancialChargeEnum,
  useGenerateFinancialCharge,
} from '@/hooks/use-generate-financial-charge.js';
import { ROUTES } from '@/router/routes.js';
import {
  AnnualAuditStepStatus,
  AnnualFinancialChargesDocument,
  type AnnualFinancialChargesQuery,
} from '../../../../../gql/graphql.js';
import type { TimelessDateString } from '../../../../../helpers/dates.js';
import { Badge } from '../../../../ui/badge.js';
import { Button } from '../../../../ui/button.js';
import { CardContent } from '../../../../ui/card.js';
import { Collapsible, CollapsibleContent } from '../../../../ui/collapsible.js';
import { ApprovalControl, gqlStatusToStepStatus } from '../approval-control.js';
import { BaseStepCard, type BaseStepProps, type StepStatus } from '../step-base.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AnnualFinancialCharges($ownerId: UUID, $year: TimelessDate!) {
    annualFinancialCharges(ownerId: $ownerId, year: $year) {
      id
      revaluationCharge {
        id
      }
      taxExpensesCharge {
        id
      }
      depreciationCharge {
        id
      }
      recoveryReserveCharge {
        id
      }
      vacationReserveCharge {
        id
      }
      bankDepositsRevaluationCharge {
        id
      }
      securitiesFairValueCharge {
        id
      }
      securitiesFairValueChargeRequired
    }
  }
`;

interface Step04Props extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
}

type ChargeKey =
  | 'revaluationCharge'
  | 'taxExpensesCharge'
  | 'depreciationCharge'
  | 'recoveryReserveCharge'
  | 'vacationReserveCharge'
  | 'bankDepositsRevaluationCharge'
  | 'securitiesFairValueCharge';

interface ChargeItem {
  key: ChargeKey;
  label: string;
  generateType: FinancialChargeEnum;
  /**
   * Whether the year's step needs the charge: always, never, or as the year's charges answer
   * (a securities fair value charge is needed once the business set up its tax categories)
   */
  required: boolean | ((charges: AnnualFinancialChargesQuery['annualFinancialCharges']) => boolean);
  /** What the charge books, in one sentence */
  description: string;
  /**
   * How the server computes the charge's ledger, step by step. Mirrors the ledger generators in
   * `packages/server/src/modules/ledger/resolvers/ledger-generation/financial-ledger-generation/`:
   * keep the two in step when the logic changes
   */
  logic: string[];
}

const CHARGE_ITEMS: ChargeItem[] = [
  {
    key: 'revaluationCharge',
    label: 'Revaluation Charge',
    generateType: FinancialChargeEnum.Revaluation,
    required: true,
    description:
      'Revalues foreign-currency balances to the exchange rate of 31/12, booking the exchange differences as financing income or expense.',
    logic: [
      'Covers every financial account held in a foreign currency, and every tax category marked "revalue at year end" (in each foreign currency it holds a balance in).',
      "Takes each one's cumulative ledger balance up to 31/12, in local currency and in the foreign currency. Earlier years' revaluations are part of that balance, so only this year's change is booked.",
      'The gap between the carried local balance and the foreign balance at the 31/12 rate is booked between the account and the exchange revaluation tax category. Gaps below half an agora are skipped.',
      'An account currency with no exchange rate on 31/12 fails the charge; a currency held only by a revalued tax category is reported on that category and skipped.',
    ],
  },
  {
    key: 'taxExpensesCharge',
    label: 'Tax Expenses Charge',
    generateType: FinancialChargeEnum.TaxExpenses,
    required: true,
    description:
      "Books the year's current corporate income tax expense, owed to the tax authority.",
    logic: [
      "Starts from the year's profit before tax, as in the profit and loss report.",
      'Adds back what is not deductible: fines, untaxable gifts, excess business trip and salary expenses, reserves (sort code 931), non-taxable linkage differences and the unrealized securities fair value gain or loss.',
      "Replaces the year's R&D expenses with a third of the R&D expenses of this year and the two before it (R&D is deducted over three years).",
      "Taxes sort code 991 income (such as capital gains on fixed assets) at the regular rate and the rest at the year's tax rate, the preferred rate under a tax incentive regime.",
      'Debits the tax expenses tax category and credits the tax authority on 31/12. A loss year books no tax: the loss is carried forward.',
    ],
  },
  {
    key: 'securitiesFairValueCharge',
    label: 'Securities Fair Value Charge',
    generateType: FinancialChargeEnum.SecuritiesFairValue,
    required: charges => charges.securitiesFairValueChargeRequired,
    description:
      'Measures marketable securities at their fair value on 31/12 for the annual reports, and reverses the entries on 1/1 of the next year.',
    logic: [
      'Covers each Marketable (tradable) security held on 31/12. Long-term investments are not revalued.',
      "Compares the holding's year-end value with its FIFO cost. The price is the one set on the year-end prices screen, else the bank's market price on or before 31/12.",
      'Books the unrealized gain or loss between the fair value adjustment tax category and the fair value gain or loss tax category.',
      'Reverses every entry on 1/1, so later calculations keep working on cost. The gain or loss is left out of taxable income: securities are taxed when sold.',
      'Required once the fair value adjustment tax category is set in the securities settings.',
    ],
  },
  {
    key: 'bankDepositsRevaluationCharge',
    label: 'Bank Deposits Revaluation Charge',
    generateType: FinancialChargeEnum.BankDeposits,
    required: false,
    description:
      'Revalues the principal of foreign-currency bank deposits to the 31/12 exchange rate.',
    logic: [
      "Covers each of the business's bank deposits held in a foreign currency.",
      'Uses the timeline the deposit charges are booked with: the carried principal is revalued from its last event, or the previous year end, to the 31/12 rate.',
      'Books the difference between the bank deposits business and the exchange revaluation tax category: the deposit is debited when its value rose and credited when it fell.',
      'A deposit whose timeline cannot be built is reported and skipped; the others are still revalued.',
    ],
  },
  {
    key: 'depreciationCharge',
    label: 'Depreciation Charge',
    generateType: FinancialChargeEnum.Depreciation,
    required: false,
    description: "Books the year's depreciation of fixed assets, split by department.",
    logic: [
      "Computes each depreciation record's depreciation for the year from its cost, its category's rate and its disposals. Assets that are fully depreciated, disposed of or in a 0% category add nothing.",
      'Debits the R&D, general and management, and marketing depreciation expenses tax categories with their totals, and credits the accumulated depreciation tax category with the sum, on 31/12.',
      "Also books the year's write-offs and other disposals that have no charge of their own.",
    ],
  },
  {
    key: 'recoveryReserveCharge',
    label: 'Recovery Reserve Charge',
    generateType: FinancialChargeEnum.RecoveryReserve,
    required: false,
    description:
      "Adjusts the provision for employees' recovery pay (dmei havra'a) earned but not yet paid.",
    logic: [
      'Covers employees still employed after 31/12.',
      'Every monthly salary record earns a twelfth of the yearly recovery days for the seniority (5 days in the first year, rising to 10 from the 20th), times the job percentage (or hours over average monthly hours), times the recovery day value in force.',
      'Subtracts the recovery pay already paid on the payslips, giving the reserve owed at year end.',
      'Books only the change from the reserve already in the ledger before 31/12: an increase debits recovery reserve expenses and credits the reserve, a decrease does the reverse.',
    ],
  },
  {
    key: 'vacationReserveCharge',
    label: 'Vacation Reserve Charge',
    generateType: FinancialChargeEnum.VacationReserve,
    required: false,
    description: "Adjusts the provision for employees' unused vacation days.",
    logic: [
      'Covers employees still employed after 31/12.',
      'Counts the vacation days earned by seniority at 31/12 (12 a year for the first 5 years, 17 for years 6 to 8, 23 from the 9th) together with the vacation day balances on the payslips.',
      "Scales them by the employee's average job percentage, and values them at the daily salary: the last month's base salary and global overtime (or hourly rate times average monthly hours), over average monthly work days.",
      'Books only the change from the reserve already in the ledger before 31/12: an increase debits vacation reserve expenses and credits the reserve, a decrease does the reverse.',
    ],
  },
];

export function Step04FinancialCharges(props: Step04Props) {
  const [status, setStatus] = useState<StepStatus>('loading');
  const [isExpanded, setIsExpanded] = useState(false);
  const [overriddenStatus, setOverriddenStatus] = useState<StepStatus | undefined>(undefined);
  const { adminBusinessId, id, onStatusChange, year } = props;
  const yearEndDate = `${year}-12-31` as TimelessDateString;
  const { fetching: generatingCharge, generateFinancialCharge } = useGenerateFinancialCharge();

  const [{ data, fetching, error }, refetchFinancialCharges] = useQuery({
    query: AnnualFinancialChargesDocument,
    variables: {
      ownerId: adminBusinessId,
      year: yearEndDate,
    },
  });

  const persistedStepRecord = useMemo(() => {
    if (!Array.isArray(props.manualData)) return undefined;
    return props.manualData.find(record => record.stepId === id);
  }, [props.manualData, id]);

  const persistedManualStatus = useMemo<StepStatus | undefined>(() => {
    const persistedStatus = persistedStepRecord?.status;
    if (!persistedStatus) return undefined;
    return gqlStatusToStepStatus(persistedStatus as AnnualAuditStepStatus);
  }, [persistedStepRecord]);

  const persistedManualNotes = persistedStepRecord?.notes ?? null;

  // Apply persisted override if it exists
  useEffect(() => {
    if (persistedManualStatus) {
      setOverriddenStatus(persistedManualStatus);
    }
  }, [persistedManualStatus]);

  // Report status changes to parent
  useEffect(() => {
    const finalStatus = overriddenStatus ?? status;
    if (onStatusChange) {
      onStatusChange(id, finalStatus);
    }
  }, [status, overriddenStatus, onStatusChange, id]);

  const chargeRows = useMemo(() => {
    const result = data?.annualFinancialCharges;

    return CHARGE_ITEMS.map(item => {
      const chargeId = result?.[item.key]?.id;
      return {
        ...item,
        required:
          typeof item.required === 'function' ? !!result && item.required(result) : item.required,
        chargeId,
        exists: !!chargeId,
      };
    });
  }, [data]);

  useEffect(() => {
    if (!adminBusinessId) {
      setStatus('blocked');
      return;
    }

    if (fetching || generatingCharge) {
      setStatus('loading');
      return;
    }

    if (error || !data?.annualFinancialCharges) {
      setStatus('blocked');
      return;
    }

    const requiredRows = chargeRows.filter(item => item.required);
    const requiredCompleted = requiredRows.filter(item => item.exists).length;

    if (requiredCompleted === requiredRows.length) {
      setStatus('completed');
    } else if (requiredCompleted > 0) {
      setStatus('in-progress');
    } else {
      setStatus('pending');
    }
  }, [adminBusinessId, chargeRows, data, error, fetching, generatingCharge]);

  const onGenerateClicked = useCallback(
    async (type: FinancialChargeEnum) => {
      if (!adminBusinessId) {
        return;
      }
      const generationSucceeded = await generateFinancialCharge({
        type,
        ownerId: adminBusinessId,
        date: yearEndDate,
      });

      if (generationSucceeded) {
        await refetchFinancialCharges();
      }
    },
    [adminBusinessId, generateFinancialCharge, refetchFinancialCharges, yearEndDate],
  );

  const getChargeStatusIcon = (item: { exists: boolean; required: boolean }) => {
    if (item.exists) {
      return <CheckCircle2 className="h-4 w-4 text-green-600" />;
    }
    if (item.required) {
      return <AlertCircle className="h-4 w-4 text-orange-600" />;
    }
    return <AlertCircle className="h-4 w-4 text-gray-400" />;
  };

  const getChargeBadge = (item: { exists: boolean; required: boolean }) => {
    if (item.exists) {
      return <Badge variant="default">Exists</Badge>;
    }
    if (item.required) {
      return <Badge variant="outline">Missing</Badge>;
    }
    return <Badge variant="secondary">Optional</Badge>;
  };
  const finalStatus = overriddenStatus ?? status;
  const statusMismatch = overriddenStatus && overriddenStatus !== status;

  return (
    <BaseStepCard
      {...props}
      status={finalStatus}
      statusIndicator={
        fetching ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : statusMismatch ? (
          <Badge variant="outline" className="text-xs border-blue-200 text-blue-700">
            Manual override
          </Badge>
        ) : undefined
      }
      isExpanded={isExpanded}
      onToggleExpanded={() => setIsExpanded(prev => !prev)}
    >
      {adminBusinessId && (
        <Collapsible open={isExpanded}>
          <CollapsibleContent>
            <CardContent className="pt-0 border-t">
              <p className="mt-3 text-xs text-muted-foreground">
                Each charge is booked on 31/12 of the year, and its ledger also includes any misc
                expenses added to it.
              </p>
              <div className="space-y-2 mt-2">
                {chargeRows.map(item => (
                  <div key={item.key} className="p-3 rounded-lg border bg-background space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        {getChargeStatusIcon(item)}
                        <span className="text-sm font-medium">{item.label}</span>
                        {getChargeBadge(item)}
                      </div>

                      {item.exists && item.chargeId ? (
                        <Button variant="outline" size="sm" asChild>
                          <a href={ROUTES.CHARGES.DETAIL(item.chargeId)}>View</a>
                        </Button>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onGenerateClicked(item.generateType)}
                          disabled={generatingCharge || status === 'loading'}
                        >
                          <PlusCircle className="h-4 w-4 mr-1" />
                          Generate
                        </Button>
                      )}
                    </div>

                    <div className="pl-6 space-y-1">
                      <p className="text-sm text-muted-foreground">{item.description}</p>
                      <ul className="list-disc pl-4 space-y-0.5 text-xs text-muted-foreground">
                        {item.logic.map(step => (
                          <li key={step}>{step}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
            {adminBusinessId && (
              <div className="px-6 pb-4 pt-2 border-t">
                <ApprovalControl
                  ownerId={adminBusinessId}
                  year={year}
                  stepId={id}
                  initialStatus={
                    (persistedStepRecord?.status as AnnualAuditStepStatus | undefined) ?? undefined
                  }
                  initialNotes={persistedManualNotes}
                  onSaved={status => setOverriddenStatus(status)}
                />
              </div>
            )}
          </CollapsibleContent>
        </Collapsible>
      )}
    </BaseStepCard>
  );
}
