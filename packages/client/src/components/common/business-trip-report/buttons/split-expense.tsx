import { useState, type FormEvent, type ReactElement } from 'react';
import { Split } from 'lucide-react';
import type { Currency } from '../../../../gql/graphql.js';
import { formatAmountWithCurrency } from '../../../../helpers/currency.js';
import { useSplitBusinessTripExpense } from '../../../../hooks/use-split-business-trip-expense.js';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../ui/dialog.js';
import { Input } from '../../../ui/input.js';
import { Label } from '../../../ui/label.js';
import { Spinner } from '../../../ui/spinner.js';
import { Tooltip } from '../../tooltip.js';

type Traveller = { id: string; name: string };

type Props = {
  expenseId: string;
  travellers: Traveller[];
  /** The part of each traveller now, from 0 to 1 */
  portions: ReadonlyMap<string, number>;
  /** What was paid, for showing each one's part of it */
  paid: { raw: number; currency: Currency } | null;
  onSaved: () => void;
};

/**
 * `Dana 60%` and `Noam 40%`, a line for each, for an expense that more than one traveller carries.
 * A bill that a whole group shares equally says so, without a list of everybody.
 */
export function splitLines(
  travellers: Traveller[],
  portions: ReadonlyMap<string, number>,
): string[] {
  const carriers = travellers.filter(({ id }) => portions.get(id));
  if (carriers.length < 2) {
    return [];
  }
  const percents = carriers.map(({ id }) => percent(portions.get(id)!));
  if (
    carriers.length > 2 &&
    carriers.length === travellers.length &&
    new Set(percents).size === 1
  ) {
    return [t('Equally between all {count} travellers', { count: carriers.length })];
  }
  return carriers.map(({ name }, index) => `${name} ${percents[index]}%`);
}

const percent = (portion: number): number => Math.round(portion * 10_000) / 100;

/** The part of each traveller, from what was written for each; null when nothing was. */
export function portionsOf(weights: ReadonlyMap<string, string>): Map<string, number> | null {
  const numbers = [...weights].map(([id, weight]) => [id, Number(weight || 0)] as const);
  const total = numbers.reduce((sum, [, weight]) => sum + weight, 0);
  if (!(total > 0) || numbers.some(([, weight]) => weight < 0)) {
    return null;
  }
  return new Map(numbers.map(([id, weight]) => [id, weight / total]));
}

export function SplitExpense(props: Props): ReactElement {
  const [opened, setOpened] = useState(false);
  return (
    <>
      <Tooltip asChild content={t('Split between travellers')}>
        <Button
          variant="ghost"
          size="icon"
          className="size-6"
          aria-label={t('Split between travellers')}
          onClick={event => {
            event.stopPropagation();
            setOpened(true);
          }}
        >
          <Split className="size-4" />
        </Button>
      </Tooltip>
      {opened && <SplitDialog {...props} onClose={() => setOpened(false)} />}
    </>
  );
}

function SplitDialog({
  expenseId,
  travellers,
  portions,
  paid,
  onSaved,
  onClose,
}: Props & { onClose: () => void }): ReactElement {
  const { splitBusinessTripExpense, fetching } = useSplitBusinessTripExpense();
  const [weights, setWeights] = useState<ReadonlyMap<string, string>>(
    () =>
      new Map(
        travellers.map(({ id }) => [id, String(percent(portions.get(id) ?? 0) || '')] as const),
      ),
  );
  const parts = portionsOf(weights);

  async function save(shares: { attendeeId: string; weight: number }[]): Promise<void> {
    if (await splitBusinessTripExpense({ expenseId, shares })) {
      onSaved();
      onClose();
    }
  }

  function onSubmit(event: FormEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (parts) {
      void save(
        [...parts]
          .filter(([, portion]) => portion > 0)
          .map(([attendeeId]) => ({ attendeeId, weight: Number(weights.get(attendeeId)) })),
      );
    }
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="sm:max-w-lg" onClick={event => event.stopPropagation()}>
        <form onSubmit={onSubmit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{t('Split between travellers')}</DialogTitle>
            <DialogDescription>
              {t(
                'Write how much of the expense is for each traveller. Parts, percentages and amounts all work.',
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            {travellers.map(({ id, name }) => (
              <div key={id} className="grid grid-cols-[1fr_7rem_7rem] items-center gap-3">
                <Label htmlFor={`split-${id}`}>{name}</Label>
                <Input
                  id={`split-${id}`}
                  type="number"
                  min={0}
                  step="any"
                  value={weights.get(id) ?? ''}
                  onChange={event => setWeights(new Map(weights).set(id, event.target.value))}
                />
                <p className="text-hc-fg-2 text-end text-sm tabular-nums rtl:text-start">
                  <bdi dir="ltr">
                    {parts &&
                      (paid
                        ? formatAmountWithCurrency((parts.get(id) ?? 0) * paid.raw, paid.currency)
                        : `${percent(parts.get(id) ?? 0)}%`)}
                  </bdi>
                </p>
              </div>
            ))}
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="ghost"
              className="me-auto"
              disabled={fetching}
              onClick={() => void save([])}
            >
              {t('Usual split')}
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={!parts || fetching}>
              {fetching && <Spinner />}
              {t('Save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
