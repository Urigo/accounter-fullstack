import type { ReactElement } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { formatMonthYear } from '../../helpers/dates.js';
import { shiftMonth } from '../../helpers/months.js';
import { t } from '../../i18n/index.js';
import { Button } from '../ui/button.js';

/**
 * The previous and next month of a screen that shows one, one click each. The pointer reaching a
 * button may start fetching that month, so it usually shows without a wait.
 */
export function MonthSwitcher({
  month,
  hrefOf,
  prefetch,
}: {
  /** `yyyy-MM` */
  month: string;
  hrefOf: (month: string) => string;
  prefetch?: (month: string) => void;
}): ReactElement {
  const [year, monthNumber] = month.split('-').map(Number);
  const step = (by: -1 | 1) => {
    const target = shiftMonth(month, by);
    const Icon = by === -1 ? ChevronLeft : ChevronRight;
    return (
      <Button
        asChild
        variant="outline"
        size="icon"
        className="size-7.5"
        aria-label={by === -1 ? t('Previous month') : t('Next month')}
      >
        <Link
          to={hrefOf(target)}
          onPointerEnter={() => prefetch?.(target)}
          onFocus={() => prefetch?.(target)}
        >
          <Icon className="size-5 rtl:rotate-180" />
        </Link>
      </Button>
    );
  };
  return (
    <div className="flex items-center gap-1">
      {step(-1)}
      <span className="min-w-32 text-center text-sm font-medium">
        {formatMonthYear(new Date(year, monthNumber - 1, 1), 'long')}
      </span>
      {step(1)}
    </div>
  );
}
