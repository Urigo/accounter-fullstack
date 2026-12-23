'use client';

import React, { useEffect, type ComponentProps } from 'react';
import { format } from 'date-fns';
import { CalendarIcon } from 'lucide-react';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group.js';
import { TIMELESS_DATE_REGEX, type TimelessDateString } from '@/helpers/index.js';
import { t } from '../../../i18n/index.js';
import { usePortalContainer } from '../../../providers/portal-container.js';
import { Calendar } from '../../ui/calendar.js';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.js';

function parseFullDateInput(value: string): TimelessDateString | undefined {
  if (!TIMELESS_DATE_REGEX.test(value)) {
    return undefined;
  }

  return value as TimelessDateString;
}

function timelessDateStringToDate(value: TimelessDateString): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

type Props = Omit<ComponentProps<'input'>, 'value' | 'onChange'> & {
  value?: TimelessDateString;
  onChange?: (date?: TimelessDateString | null) => void;
};

export function DatePickerInput({ value: valueDate, onChange, disabled, id, ...props }: Props) {
  const generatedId = React.useId();
  const inputId = id ?? generatedId;
  const [open, setOpen] = React.useState(false);
  // Inside a modal layer (e.g. the vaul Drawer used by PopUpDrawer) a popover portaled to
  // `document.body` sits outside the dialog's focus scope, so the calendar's day buttons cannot be
  // focused and clicking them counts as "outside" the drawer, closing it. Portal into the layer's
  // own element instead, and make the popover modal so it stays interactive.
  // See `usePortalContainer` and https://github.com/emilkowalski/vaul/issues/496
  const portalContainer = usePortalContainer();
  const [date, setDate] = React.useState<TimelessDateString | undefined>(valueDate);
  const [month, setMonth] = React.useState<Date | undefined>(
    date ? timelessDateStringToDate(date) : undefined,
  );
  const [value, setValue] = React.useState(date ?? '');
  const invalidStructure = value.trim() !== '' && !parseFullDateInput(value);
  const invalidMessageId = `${inputId}-date-format-error`;
  const describedBy = [
    typeof props['aria-describedby'] === 'string' ? props['aria-describedby'] : undefined,
    invalidStructure ? invalidMessageId : undefined,
  ]
    .filter(Boolean)
    .join(' ');

  useEffect(() => {
    setDate(prevDate => {
      const externalDate = valueDate ?? null;
      const internalDate = prevDate ?? null;

      if (externalDate === internalDate) {
        return prevDate;
      }

      setMonth(valueDate ? timelessDateStringToDate(valueDate) : undefined);
      setValue(valueDate ?? '');
      return valueDate;
    });
  }, [valueDate]);

  return (
    <div className="space-y-1">
      <InputGroup>
        <InputGroupInput
          {...props}
          disabled={disabled}
          id={inputId}
          value={value}
          placeholder={t('Select date')}
          aria-invalid={invalidStructure}
          aria-describedby={describedBy || undefined}
          onChange={e => {
            const nextValue = e.target.value;

            setValue(nextValue);

            if (nextValue.trim() === '') {
              setDate(undefined);
              onChange?.(null);
              return;
            }

            const nextDate = parseFullDateInput(nextValue);

            if (nextDate) {
              setDate(nextDate);
              setMonth(nextDate ? timelessDateStringToDate(nextDate) : undefined);
              onChange?.(nextDate);
            }
          }}
          onKeyDown={e => {
            if (e.key === 'ArrowDown' && !disabled) {
              e.preventDefault();
              setOpen(true);
            }
          }}
        />
        <InputGroupAddon align="inline-end">
          {/* `disabled` has to reach the trigger too, and gate `open`: disabling only the text
              input leaves the calendar a live way to change the value, and a popover already open
              when the field becomes disabled would stay open. */}
          <Popover
            open={open && !disabled}
            onOpenChange={next => setOpen(next && !disabled)}
            modal={!!portalContainer}
          >
            <PopoverTrigger asChild>
              <InputGroupButton
                variant="ghost"
                size="icon-xs"
                aria-label={t('Select date')}
                disabled={disabled}
              >
                <CalendarIcon />
                <span className="sr-only">{t('Select date')}</span>
              </InputGroupButton>
            </PopoverTrigger>
            <PopoverContent
              className="w-auto overflow-hidden p-0"
              align="end"
              alignOffset={-8}
              sideOffset={10}
              container={portalContainer}
            >
              <Calendar
                mode="single"
                selected={date ? timelessDateStringToDate(date) : undefined}
                month={month}
                onMonthChange={setMonth}
                onSelect={(date?: Date | null) => {
                  const newDate = date
                    ? (format(date, 'yyyy-MM-dd') as TimelessDateString)
                    : undefined;
                  setValue(newDate ?? '');
                  setDate(newDate);
                  onChange?.(newDate ?? null);
                  setOpen(false);
                }}
              />
            </PopoverContent>
          </Popover>
        </InputGroupAddon>
      </InputGroup>
      {invalidStructure ? (
        <p id={invalidMessageId} className="text-destructive text-xs">
          {t('Date must use YYYY-MM-DD format.')}
        </p>
      ) : null}
    </div>
  );
}
