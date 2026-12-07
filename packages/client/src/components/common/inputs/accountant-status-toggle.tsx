import { useRef, type KeyboardEvent, type ReactElement } from 'react';
import { AccountantStatus } from '../../../gql/graphql.js';
import { cn } from '../../../lib/utils.js';
import { accountantApprovalOptions } from './accountant-status-menu.js';

const ORDER = [
  AccountantStatus.Approved,
  AccountantStatus.Pending,
  AccountantStatus.Unapproved,
] as const;

// The selected segment takes its status's colours; the others stay grey until hovered.
const SELECTED_CLASSES: Record<AccountantStatus, string> = {
  [AccountantStatus.Approved]:
    'bg-green-100 text-green-700 dark:bg-green-950/60 dark:text-green-400',
  [AccountantStatus.Pending]:
    'bg-yellow-100 text-yellow-700 dark:bg-yellow-950/60 dark:text-yellow-400',
  [AccountantStatus.Unapproved]: 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400',
};

const HOVER_CLASSES: Record<AccountantStatus, string> = {
  [AccountantStatus.Approved]: 'hover:bg-green-50 hover:text-green-600',
  [AccountantStatus.Pending]: 'hover:bg-yellow-50 hover:text-yellow-600',
  [AccountantStatus.Unapproved]: 'hover:bg-red-50 hover:text-red-600',
};

export interface AccountantStatusToggleProps {
  value: AccountantStatus | null;
  onChange: (status: AccountantStatus) => void;
  disabled?: boolean;
}

/**
 * The accountant status as three segments, approved, pending and unapproved, with the current one
 * coloured. Any other status is one click away, where the menu (`AccountantStatusMenu`) takes two.
 *
 * It is a radio group: Tab reaches the current status, the arrow keys move between the segments,
 * and Space or Enter sets the focused one. Unlike plain radio buttons, an arrow key does not set
 * the status on its own: each change is saved straight away, so stepping past a status would save
 * it. Like the menu, it owns no state and runs no mutations.
 */
export function AccountantStatusToggle({
  value,
  onChange,
  disabled = false,
}: AccountantStatusToggleProps): ReactElement {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // With no status yet, the first segment is the one Tab reaches.
  const focusIndex = Math.max(value ? ORDER.indexOf(value) : 0, 0);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (step === 0) {
      return;
    }
    event.preventDefault();
    const current = refs.current.findIndex(button => button === document.activeElement);
    const next = (Math.max(current, 0) + step + ORDER.length) % ORDER.length;
    refs.current[next]?.focus();
  };

  return (
    // The group is a composite widget: focus goes to its radios (roving tabindex), not to it.
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus
    <div
      role="radiogroup"
      aria-label="Accountant status"
      onKeyDown={onKeyDown}
      className={cn(
        'inline-flex shrink-0 overflow-hidden rounded-md border border-gray-300 dark:border-gray-700',
        disabled && 'opacity-50',
      )}
      data-accountant-status-toggle=""
    >
      {ORDER.map((status, index) => {
        const option = accountantApprovalOptions[status];
        const Icon = option.icon;
        const selected = value === status;
        return (
          <button
            key={status}
            ref={element => {
              refs.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={option.label}
            title={option.label}
            tabIndex={index === focusIndex ? 0 : -1}
            disabled={disabled}
            onClick={() => {
              if (!selected) {
                onChange(status);
              }
            }}
            className={cn(
              'flex h-6 w-6 items-center justify-center text-gray-400 transition-colors focus-visible:relative focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed',
              index > 0 && 'border-l border-gray-200 dark:border-gray-700',
              selected ? SELECTED_CLASSES[status] : !disabled && HOVER_CLASSES[status],
            )}
          >
            <Icon className="size-3.5" />
          </button>
        );
      })}
    </div>
  );
}
