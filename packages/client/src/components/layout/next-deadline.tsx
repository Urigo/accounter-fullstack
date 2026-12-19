import { useMemo, type ReactElement } from 'react';
import { CalendarClock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { t } from '../../i18n/index.js';
import {
  daysUntil,
  describeDaysUntil,
  formatDayMonth,
  upcomingFilingDeadlines,
} from '../../lib/filing-deadlines.js';
import { cn } from '../../lib/utils.js';
import { Button } from '../ui/button.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.js';

/** Within this many days a deadline is shown in amber. */
const SOON_DAYS = 3;

/** The next statutory filing date, with the ones after it in a menu. */
export function NextDeadline(): ReactElement | null {
  const today = new Date();
  const dayKey = today.toDateString();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputed once a day, not per render
  const deadlines = useMemo(() => upcomingFilingDeadlines(today, 4), [dayKey]);
  const next = deadlines[0];
  if (!next) {
    return null;
  }
  const days = daysUntil(next.dueDate, today);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={cn(
            'h-8 gap-1.5 px-2 font-normal',
            days <= SOON_DAYS ? 'text-amber-700' : 'text-muted-foreground',
          )}
          title={t('{title}: due {date}', {
            title: next.title,
            date: formatDayMonth(next.dueDate),
          })}
          data-slot="next-deadline"
        >
          <CalendarClock className="size-4" />
          <span className="hidden xl:inline">
            {t('{title} due {when}', { title: next.shortTitle, when: describeDaysUntil(days) })}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-96">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          {t('Upcoming filing deadlines')}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {deadlines.map(deadline => (
          <DropdownMenuItem key={deadline.id} asChild>
            <Link to={deadline.href} className="flex justify-between gap-4">
              <span className="truncate">{deadline.title}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {formatDayMonth(deadline.dueDate)}
              </span>
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <p className="px-2 py-1.5 text-xs text-muted-foreground">
          {t(
            'Statutory dates for a monthly VAT reporter. A date on a weekend or holiday usually moves to the next working day.',
          )}
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
