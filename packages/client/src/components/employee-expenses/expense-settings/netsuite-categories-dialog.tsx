import { useState, type FormEvent, type ReactElement } from 'react';
import { useAddExpenseTypesFromNetSuite } from '../../../hooks/use-expense-settings.js';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import { Checkbox } from '../../ui/checkbox.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js';
import { Label } from '../../ui/label.js';
import { Spinner } from '../../ui/spinner.js';

export type NetSuiteCategory = {
  readonly id: string;
  readonly name: string;
  readonly description: string | null | undefined;
};

/** Takes types of expenses from the expense categories of NetSuite. Mounted is open. */
export function NetSuiteCategoriesDialog({
  categories,
  onClose,
  onAdded,
}: {
  categories: readonly NetSuiteCategory[];
  onClose: () => void;
  onAdded: () => void;
}): ReactElement {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(categories.map(({ id }) => id)),
  );
  const { fetching, addExpenseTypesFromNetSuite } = useAddExpenseTypesFromNetSuite();

  function toggle(id: string, isChosen: boolean): void {
    const next = new Set(chosen);
    if (isChosen) {
      next.add(id);
    } else {
      next.delete(id);
    }
    setChosen(next);
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (await addExpenseTypesFromNetSuite([...chosen])) {
      onAdded();
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent>
        <form onSubmit={event => void submit(event)} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t('Expense categories of NetSuite')}</DialogTitle>
            <DialogDescription>
              {t(
                'Each becomes a type that employees can choose, already matched to its category in NetSuite.',
              )}
            </DialogDescription>
          </DialogHeader>
          <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto">
            {categories.map(({ id, name, description }) => (
              <li key={id} className="flex items-start gap-3">
                <Checkbox
                  id={`netsuite-category-${id}`}
                  checked={chosen.has(id)}
                  onCheckedChange={value => toggle(id, value === true)}
                />
                <Label htmlFor={`netsuite-category-${id}`} className="flex flex-col items-start">
                  {name}
                  {description && <span className="font-normal text-hc-fg-2">{description}</span>}
                </Label>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={chosen.size === 0 || fetching}>
              {fetching && <Spinner />}
              {t('Add ({count})', { count: chosen.size })}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
