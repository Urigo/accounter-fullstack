import { useEffect, useState, type ReactElement } from 'react';
import { Lock, Pencil } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import type { SecurityEventDateSource } from '../../gql/graphql.js';
import type { TimelessDateString } from '../../helpers/dates.js';
import {
  useSecurityExecutionEventDate,
  type SecurityEventDateResult,
} from '../../hooks/use-security-execution-event-date.js';
import { t } from '../../i18n/index.js';
import { Badge } from '../ui/badge.js';
import { Button } from '../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog.js';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '../ui/form.js';
import { Input } from '../ui/input.js';
import { Textarea } from '../ui/textarea.js';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip.js';
import { formatSecurityDate } from './security-executions-table.js';

type EventDate = Pick<SecurityEventDateResult, 'date' | 'source' | 'note' | 'isLocked'>;

/** Which of the execution's dates the event date is, in words. */
export const EVENT_DATE_SOURCE_LABELS: Record<SecurityEventDateSource, string> = {
  TRADE_DATE: t('Trade date'),
  REDEMPTION_DATE: t('Redemption date'),
  PAYMENT_DATE: t('Payment date'),
  VALUE_DATE: t('Value date'),
  DISTRIBUTION_DATE: t('Distribution date'),
  OVERRIDE: t('Corrected'),
};

interface Props {
  executionId: string;
  eventDate: EventDate;
}

/**
 * The date an execution is priced at (the Bank of Israel rate of that day), where it was read
 * from, and a dialog to correct it by hand, or to confirm a flagged date that is right.
 */
export function SecurityEventDateCell({ executionId, eventDate: initial }: Props): ReactElement {
  // Saved changes show at once; the screen's own data catches up on its next load.
  const [eventDate, setEventDate] = useState<EventDate>(initial);
  useEffect(() => setEventDate(initial), [initial]);
  const [open, setOpen] = useState(false);

  const isOverride = eventDate.source === 'OVERRIDE';

  return (
    <div className="flex flex-row items-center gap-1">
      <span>{formatSecurityDate(eventDate.date)}</span>
      {isOverride ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge variant="secondary">{EVENT_DATE_SOURCE_LABELS.OVERRIDE}</Badge>
          </TooltipTrigger>
          <TooltipContent className="max-w-xs">
            {eventDate.note
              ? t('Corrected by hand: {note}', { note: eventDate.note })
              : t('Corrected by hand')}
          </TooltipContent>
        </Tooltip>
      ) : (
        eventDate.source !== 'TRADE_DATE' && (
          <Badge variant="outline">{EVENT_DATE_SOURCE_LABELS[eventDate.source]}</Badge>
        )
      )}
      {eventDate.isLocked ? (
        // A locked charge can't be regenerated, so a new date would move filed figures only
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="text-gray-400" aria-label={t('In the locked period')}>
              <Lock className="size-3" />
            </span>
          </TooltipTrigger>
          <TooltipContent className="max-w-xs">
            {t("In the locked period: its event date can't be corrected.")}
          </TooltipContent>
        </Tooltip>
      ) : (
        <Button
          variant="ghost"
          size="icon"
          className="size-6"
          aria-label={t('Correct the event date')}
          title={t('Correct the event date')}
          onClick={() => setOpen(true)}
        >
          <Pencil className="size-3" />
        </Button>
      )}
      {open && (
        <EventDateDialog
          executionId={executionId}
          eventDate={eventDate}
          onClose={() => setOpen(false)}
          onSaved={saved => {
            setEventDate(saved);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

const eventDateFormSchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, t('Pick a date'))
    .transform(value => value as TimelessDateString),
  note: z.string().trim().min(1, t('Say why the date is corrected, or that it was checked')),
});

type EventDateFormInput = z.input<typeof eventDateFormSchema>;
type EventDateForm = z.output<typeof eventDateFormSchema>;

function EventDateDialog({
  executionId,
  eventDate,
  onClose,
  onSaved,
}: {
  executionId: string;
  eventDate: EventDate;
  onClose: () => void;
  onSaved: (eventDate: EventDate) => void;
}): ReactElement {
  const isOverride = eventDate.source === 'OVERRIDE';
  const source = EVENT_DATE_SOURCE_LABELS[eventDate.source].toLowerCase();
  const form = useForm<EventDateFormInput, unknown, EventDateForm>({
    resolver: zodResolver(eventDateFormSchema),
    defaultValues: { date: eventDate.date, note: eventDate.note ?? '' },
  });
  const { fetching, setEventDate, clearEventDate } = useSecurityExecutionEventDate();

  const save = async (values: EventDateForm) => {
    const saved = await setEventDate({ executionId, eventDate: values.date, note: values.note });
    if (saved) onSaved(saved);
  };
  const clear = async () => {
    const cleared = await clearEventDate({ executionId });
    if (cleared) onSaved(cleared);
  };

  return (
    <Dialog open onOpenChange={next => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('Correct the event date')}</DialogTitle>
          <DialogDescription>
            {t(
              'The ledger and the capital gain price this execution at the Bank of Israel rate of this date.',
            )}{' '}
            {isOverride
              ? t('It is now the {source} entered by hand.', { source })
              : t('It is now the {source} read from the bank.', { source })}{' '}
            {t(
              "Save the same date to confirm a date the ledger flagged. The correction is kept apart from the bank's row, so a re-scrape does not undo it. Regenerate the ledger afterwards to apply it.",
            )}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(save)} className="flex flex-col gap-3">
            <FormField
              control={form.control}
              name="date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Event date')}</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="note"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Why')}</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder={t("Why the bank's date is wrong, or that it was checked")}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter className="gap-2">
              {isOverride && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={fetching}
                  onClick={clear}
                  className="me-auto"
                >
                  {t("Use the bank's date")}
                </Button>
              )}
              <Button type="button" variant="ghost" onClick={onClose}>
                {t('Cancel')}
              </Button>
              <Button type="submit" disabled={fetching}>
                {t('Save')}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
