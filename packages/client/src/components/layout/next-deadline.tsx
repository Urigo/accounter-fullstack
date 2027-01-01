import { useState, type ReactElement } from 'react';
import { CalendarClock } from 'lucide-react';
import { Link } from 'react-router';
import { useDocumentsToIssue } from '../../hooks/use-documents-to-issue.js';
import { usePaysThroughDeel } from '../../hooks/use-pays-through-deel.js';
import { t } from '../../i18n/index.js';
import {
  daysUntil,
  describeDaysUntil,
  formatDayMonth,
  upcomingDeadlines,
} from '../../lib/monthly-deadlines.js';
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
/** Enough for every kind of deadline to be listed at least once. */
const LISTED_DEADLINES = 7;

/** The next monthly filing or salary payment, with the ones after it in a menu. */
export function NextDeadline(): ReactElement | null {
  // Asked once the menu is aimed at, not on every page load. The button does not need the answer:
  // Deel salaries are due with a VAT report, which comes first.
  const [wanted, setWanted] = useState(false);
  const paysThroughDeel = usePaysThroughDeel(wanted);
  const clientDocuments = useDocumentsToIssue()?.clientDocuments;
  const today = new Date();
  const deadlines = upcomingDeadlines(today, LISTED_DEADLINES, {
    paysThroughDeel,
    clientDocuments,
  });
  const next = deadlines[0];
  if (!next) {
    return null;
  }
  const days = daysUntil(next.dueDate, today);

  return (
    <DropdownMenu onOpenChange={open => open && setWanted(true)}>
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
          onPointerEnter={() => setWanted(true)}
          onFocus={() => setWanted(true)}
        >
          <CalendarClock className="size-4" />
          <span className="hidden xl:inline">
            {t('{title} due {when}', { title: next.shortTitle, when: describeDaysUntil(days) })}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-96">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          {t('Upcoming deadlines')}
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
            'Filing dates are for a monthly VAT reporter, and usually move to the next working day from a weekend or holiday. Pay salaries before one.',
          )}
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
