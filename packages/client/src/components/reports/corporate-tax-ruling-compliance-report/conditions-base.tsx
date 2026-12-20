import { useState, type ReactElement } from 'react';
import { useQuery } from 'urql';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import { Label } from '@/components/ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select.js';
import { Textarea } from '@/components/ui/textarea.js';
import {
  CorporateTaxRulingConditionsBaseDocument,
  type CorporateTaxRulingConditionsBaseQuery,
} from '@/gql/graphql.js';
import {
  useClearBusinessDevelopmentArea,
  useSetBusinessDevelopmentArea,
} from '@/hooks/use-tax-ruling-conditions.js';
import { DownloadCSVButton } from '../../common/buttons/download-csv-button.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import {
  complianceText,
  conditionsAppendixCsv,
  developmentAreaText,
} from './conditions-appendix.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query CorporateTaxRulingConditionsBase($years: [Int!]!) {
    corporateTaxRulingComplianceReport(years: $years) {
      id
      year
      usesDefaultConditions
      developmentAreaList
      conditions {
        id
        kind
        rule
        excludeAreaA
        numerator {
          formatted
          raw
        }
        denominator {
          formatted
          raw
        }
        ratio {
          formatted
          value
        }
        isCompliant
        undecidedReason
        excludedAreaAAmount {
          formatted
          raw
        }
        unknownAreaCount
        unknownAreaAmount {
          formatted
          raw
        }
        misclassifiedCount
        misclassifiedAmount {
          formatted
          raw
        }
        base {
          id
          counterpartyId
          counterpartyName
          amount {
            formatted
            raw
          }
          city
          country
          developmentArea
          developmentAreaSource
          matchedLocality
          developmentAreaNote
          developmentAreaSetBy
          developmentAreaSetAt
          misclassification
          inBase
        }
      }
    }
  }
`;

type Condition =
  CorporateTaxRulingConditionsBaseQuery['corporateTaxRulingComplianceReport'][number]['conditions'][number];
type BaseLine = Condition['base'][number];

type Props = {
  year: number;
  /** The admin business, the owner of the development areas set on subcontractors */
  ownerId?: string;
};

function AreaBadge({ line }: { line: BaseLine }): ReactElement | null {
  if (!line.developmentArea) {
    return null;
  }
  const variant =
    line.developmentArea === 'UNKNOWN'
      ? 'destructive'
      : line.developmentArea === 'AREA_A'
        ? 'default'
        : 'secondary';
  return (
    <Badge variant={variant} className="whitespace-nowrap">
      {developmentAreaText(line.developmentArea)}
      {line.developmentAreaSource === 'OVERRIDE' ? ' (set)' : ''}
    </Badge>
  );
}

/**
 * The conditions of the tax ruling checked for a year, each with the counterparties behind its
 * figure (amount, city, development area), so the appendix filed with the return can be checked
 * line by line. A subcontractor's area is derived from its city; where the city cannot tell, a
 * person sets it, with a note.
 */
export function TaxRulingConditionsBase({ year, ownerId }: Props): ReactElement {
  const [{ data, fetching, error }, refetch] = useQuery({
    query: CorporateTaxRulingConditionsBaseDocument,
    variables: { years: [year] },
  });
  const [settingArea, setSettingArea] = useState<BaseLine | null>(null);
  const { clearBusinessDevelopmentArea, fetching: clearing } = useClearBusinessDevelopmentArea();
  const reload = () => refetch({ requestPolicy: 'network-only' });

  if (fetching && !data) {
    return <AccounterBarSpinner className="self-center" />;
  }
  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Failed to load the tax ruling conditions</AlertTitle>
        <AlertDescription>{error.message}</AlertDescription>
      </Alert>
    );
  }
  const report = data?.corporateTaxRulingComplianceReport[0];
  if (!report) {
    return <p className="text-sm text-muted-foreground">No report for {year}.</p>;
  }

  const onClear = async (line: BaseLine) => {
    if (!line.counterpartyId) {
      return;
    }
    const cleared = await clearBusinessDevelopmentArea({
      ownerId,
      businessId: line.counterpartyId,
    });
    if (cleared !== undefined) {
      reload();
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {report.usesDefaultConditions
            ? 'No tax incentive regime in force this year sets conditions of the tax ruling: the defaults are checked. Set the conditions on the regime (business admin page, Tax incentives).'
            : 'The conditions of the tax ruling set on the regimes in force this year.'}{' '}
          {report.developmentAreaList
            ? `Development areas are derived from the published area A list ${report.developmentAreaList.split(':')[0]}.`
            : null}
        </p>
        <DownloadCSVButton
          label="Download the ruling-conditions appendix (CSV)"
          createFileVariables={async () => ({
            fileContent: conditionsAppendixCsv(year, report.conditions, report.developmentAreaList),
            fileName: `tax_ruling_conditions_${year}`,
          })}
        />
      </div>
      {!report.developmentAreaList && (
        <Alert>
          <AlertTitle>No development area A list is loaded for {year}</AlertTitle>
          <AlertDescription>
            The area of an Israeli subcontractor cannot be derived from its city for this year, so
            every one without an area set by hand is unknown and counted.
          </AlertDescription>
        </Alert>
      )}
      {report.conditions.map(condition => (
        <div key={condition.id} className="flex flex-col gap-2 rounded-md border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">{condition.rule}</span>
            <Badge
              variant={
                condition.isCompliant == null
                  ? 'outline'
                  : condition.isCompliant
                    ? 'secondary'
                    : 'destructive'
              }
            >
              {complianceText(condition.isCompliant)}
            </Badge>
          </div>
          {condition.undecidedReason && (
            <p className="text-sm text-muted-foreground">{condition.undecidedReason}</p>
          )}
          <p className="text-sm">
            {condition.numerator.formatted} of {condition.denominator.formatted}
            {condition.ratio ? ` = ${condition.ratio.formatted}` : ''}
            {condition.excludedAreaAAmount.raw !== 0 &&
              ` · ${condition.excludedAreaAAmount.formatted} in development area A left out`}
          </p>
          {condition.unknownAreaCount > 0 && (
            <Alert>
              <AlertDescription>
                {condition.unknownAreaCount} counterpart
                {condition.unknownAreaCount === 1 ? 'y has' : 'ies have'} an unknown development
                area ({condition.unknownAreaAmount.formatted}) and{' '}
                {condition.unknownAreaCount === 1 ? 'is' : 'are'} counted in the base. Fix the city
                of the business, or set its area with a note.
              </AlertDescription>
            </Alert>
          )}
          {condition.misclassifiedCount > 0 && (
            <Alert variant="destructive">
              <AlertDescription>
                {condition.misclassifiedCount} counterpart
                {condition.misclassifiedCount === 1 ? 'y is' : 'ies are'} booked to the wrong
                development category ({condition.misclassifiedAmount.formatted}). Move{' '}
                {condition.misclassifiedCount === 1 ? 'it' : 'them'} to the right category: the
                condition has no result until then.
              </AlertDescription>
            </Alert>
          )}
          {condition.base.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Counterparty</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  {condition.kind !== 'RND_SHARE_OF_INCOME' && (
                    <>
                      <TableHead>City</TableHead>
                      <TableHead>Area</TableHead>
                      <TableHead>Counted</TableHead>
                      <TableHead />
                    </>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {condition.base.map(line => (
                  <TableRow
                    key={line.id}
                    className={line.inBase ? undefined : 'text-muted-foreground'}
                  >
                    <TableCell>{line.counterpartyName ?? '(no counterparty)'}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {line.amount.formatted}
                    </TableCell>
                    {condition.kind !== 'RND_SHARE_OF_INCOME' && (
                      <>
                        <TableCell>
                          {line.city ?? '-'}
                          {line.country && line.country !== 'ISR' ? ` (${line.country})` : ''}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-1">
                            <AreaBadge line={line} />
                            {line.misclassification && (
                              <Badge variant="destructive" className="w-fit whitespace-nowrap">
                                {line.misclassification === 'MOVE_TO_FOREIGN'
                                  ? 'Move to the foreign category'
                                  : 'Move to the local category'}
                              </Badge>
                            )}
                            {/* the missing list is said once, above */}
                            {line.developmentAreaNote &&
                              (report.developmentAreaList ||
                                line.developmentAreaSource === 'OVERRIDE') && (
                                <span className="text-xs text-muted-foreground">
                                  {line.developmentAreaNote}
                                </span>
                              )}
                            {line.developmentAreaSource === 'OVERRIDE' && (
                              <span className="text-xs text-muted-foreground">
                                Set by {line.developmentAreaSetBy ?? 'unknown'}
                                {line.developmentAreaSetAt
                                  ? ` on ${String(line.developmentAreaSetAt).slice(0, 10)}`
                                  : ''}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>{line.inBase ? 'Yes' : 'No'}</TableCell>
                        <TableCell className="text-right">
                          {line.counterpartyId && line.country === 'ISR' && (
                            <div className="flex justify-end gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setSettingArea(line)}
                              >
                                Set area
                              </Button>
                              {line.developmentAreaSource === 'OVERRIDE' && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={clearing}
                                  onClick={() => onClear(line)}
                                >
                                  Use city
                                </Button>
                              )}
                            </div>
                          )}
                        </TableCell>
                      </>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      ))}
      {settingArea && (
        <SetAreaDialog
          line={settingArea}
          ownerId={ownerId}
          onClose={() => setSettingArea(null)}
          onSaved={() => {
            setSettingArea(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

type SetAreaDialogProps = {
  line: BaseLine;
  ownerId?: string;
  onClose: () => void;
  onSaved: () => void;
};

function SetAreaDialog({ line, ownerId, onClose, onSaved }: SetAreaDialogProps): ReactElement {
  const [area, setArea] = useState<'AREA_A' | 'OTHER'>(
    line.developmentArea === 'AREA_A' ? 'AREA_A' : 'OTHER',
  );
  const [note, setNote] = useState(
    line.developmentAreaSource === 'OVERRIDE' ? (line.developmentAreaNote ?? '') : '',
  );
  const { setBusinessDevelopmentArea, fetching } = useSetBusinessDevelopmentArea();

  const onSave = async () => {
    if (!line.counterpartyId || !note.trim()) {
      return;
    }
    const saved = await setBusinessDevelopmentArea({
      ownerId,
      businessId: line.counterpartyId,
      area,
      note: note.trim(),
    });
    if (saved) {
      onSaved();
    }
  };

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Development area of {line.counterpartyName}</DialogTitle>
          <DialogDescription>
            Overrides the area derived from the city ({line.city ?? 'none recorded'}). Say why: the
            address or document that shows it.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="subcontractor-area">Area</Label>
            <Select value={area} onValueChange={value => setArea(value as 'AREA_A' | 'OTHER')}>
              <SelectTrigger id="subcontractor-area" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="AREA_A">Development area A</SelectItem>
                <SelectItem value="OTHER">Israel, outside area A</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="subcontractor-area-note">Note</Label>
            <Textarea
              id="subcontractor-area-note"
              value={note}
              maxLength={1000}
              onChange={event => setNote(event.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={fetching} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={fetching || !note.trim()} onClick={onSave}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
