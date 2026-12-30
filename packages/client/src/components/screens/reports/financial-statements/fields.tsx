import { createContext, useId, type ReactElement, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { textDirection } from '../../../../helpers/text-direction.js';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import { Button } from '../../../ui/button.js';
import { Input } from '../../../ui/input.js';
import { Label } from '../../../ui/label.js';
import { Textarea } from '../../../ui/textarea.js';
import type { StatementsSettings } from './settings-types.js';

/** How a section changes the draft: by a function from the current settings to the next ones. */
export type ChangeSettings = (change: (settings: StatementsSettings) => StatementsSettings) => void;

/**
 * The keys a new row or note must not take although the draft does not have them: those of the
 * saved settings, and of everything the draft held since the editor opened. The editor fills the
 * set; a section reads it at the moment it adds something.
 */
export const ReservedKeysContext = createContext<ReadonlySet<string>>(new Set());

type TextFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** The statements' own text: right to left in either interface language, unless all in English */
  hebrew?: boolean;
  type?: 'text' | 'date';
  placeholder?: string;
  className?: string;
  testId?: string;
};

/** A labelled one-line text of the settings. */
export function TextField({
  label,
  value,
  onChange,
  hebrew = false,
  type = 'text',
  placeholder,
  className,
  testId,
}: TextFieldProps): ReactElement {
  const id = useId();
  return (
    <div className={cn('flex min-w-40 flex-col gap-1.5', className)}>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        dir={hebrew ? textDirection(value, 'rtl') : undefined}
        data-testid={testId}
        onChange={event => onChange(event.target.value)}
      />
    </div>
  );
}

type TextAreaFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** A line under the text */
  hint?: ReactNode;
  testId?: string;
};

/**
 * A labelled text of several lines that prints in the statements: right to left, as they are,
 * unless all of it is in English. A text box has one direction, while the document sets each
 * paragraph by its own letters: an English paragraph between Hebrew ones prints left to right and
 * shows here right to left.
 */
export function TextAreaField({
  label,
  value,
  onChange,
  hint,
  testId,
}: TextAreaFieldProps): ReactElement {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        dir={textDirection(value, 'rtl')}
        rows={4}
        value={value}
        data-testid={testId}
        onChange={event => onChange(event.target.value)}
      />
      {hint && <p className="text-xs text-gray-500">{hint}</p>}
    </div>
  );
}

type ListActionsProps = {
  /** What the buttons act on, for their accessible names */
  name: string;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onRemove: () => void;
};

/** Move up, move down and remove, for an entry of an ordered list. */
export function ListActions({
  name,
  onMoveUp,
  onMoveDown,
  onRemove,
}: ListActionsProps): ReactElement {
  return (
    <div className="flex shrink-0 items-center gap-1">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        disabled={!onMoveUp}
        aria-label={t('Move {name} up', { name })}
        onClick={onMoveUp}
      >
        <ArrowUp aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        disabled={!onMoveDown}
        aria-label={t('Move {name} down', { name })}
        onClick={onMoveDown}
      >
        <ArrowDown aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t('Remove {name}', { name })}
        onClick={onRemove}
      >
        <Trash2 aria-hidden="true" />
      </Button>
    </div>
  );
}
