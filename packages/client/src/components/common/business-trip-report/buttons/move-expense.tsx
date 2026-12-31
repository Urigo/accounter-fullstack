import type { ReactElement } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import { BusinessTripExpenseCategories } from '../../../../gql/schema-types.js';
import { TRIP_CATEGORY_LABELS } from '../../../../helpers/business-trips.js';
import { useMoveBusinessTripExpense } from '../../../../hooks/use-move-business-trip-expense.js';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../ui/dropdown-menu.js';
import { Tooltip } from '../../tooltip.js';

/** Lists an expense under another category, which decides the tax ceiling it counts against */
export function MoveExpense({
  expenseId,
  category,
  onMoved,
}: {
  expenseId: string;
  /** where it is now */
  category: BusinessTripExpenseCategories;
  onMoved: () => void;
}): ReactElement {
  const { moveBusinessTripExpense, fetching } = useMoveBusinessTripExpense();

  async function moveTo(category: BusinessTripExpenseCategories): Promise<void> {
    if (await moveBusinessTripExpense({ expenseId, category })) {
      onMoved();
    }
  }

  return (
    <DropdownMenu>
      <Tooltip asChild content={t('Move to another category')}>
        <DropdownMenuTrigger asChild>
          <Button
            aria-label={t('Move to another category')}
            variant="outline"
            size="icon"
            className="size-7.5"
            disabled={fetching}
            onClick={event => event.stopPropagation()}
          >
            <ArrowRightLeft className="size-5" />
          </Button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent align="end" onClick={event => event.stopPropagation()}>
        {Object.values(BusinessTripExpenseCategories)
          .filter(other => other !== category)
          .map(other => (
            <DropdownMenuItem key={other} onSelect={() => void moveTo(other)}>
              {TRIP_CATEGORY_LABELS[other]}
            </DropdownMenuItem>
          ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
