import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type RefObject,
} from 'react';
import { Command, CommandItem, CommandList } from '@/components/ui/command.js';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover.js';
import { useDiscussionMembers } from '../../../hooks/use-discussion-members.js';
import { t } from '../../../i18n/index.js';
import { filterMembers, type DiscussionMember } from './discussion-mentions.js';

/** What the text box shows of the picker, for assistive technology. */
export type MentionPickerState = {
  open: boolean;
  /** The id of the list of options (cmdk gives it one), while there is one. */
  listId: string | null;
  /** The id of the highlighted option. */
  activeOptionId: string | null;
};

/**
 * Handles a key pressed in the text box while the picker is open. Returns true when it used the
 * key, so the text box leaves it alone.
 */
export type MentionKeyHandler = (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;

type Props = {
  /** The business whose members are listed: the business of the discussion being written. */
  businessId: string;
  /** What was typed after the `@`. */
  query: string;
  /** The text box the list opens under. Focus stays in it. */
  anchor: RefObject<HTMLElement | null>;
  onPick: (member: DiscussionMember) => void;
  onDismiss: () => void;
  /** The picker puts its key handler here while it is mounted. */
  keyHandlerRef: RefObject<MentionKeyHandler | null>;
  onStateChange: (state: MentionPickerState) => void;
};

/**
 * The list of members that opens under the text box when the writer types `@` (C4). It is mounted
 * only while a mention is being typed, so the members are fetched when the list first opens and not
 * with the charge. Focus never leaves the text box: arrows move through the list, Enter or Tab pick
 * the highlighted member, Escape closes it, all through `keyHandlerRef`; a click picks too.
 *
 * It shows nothing when what was typed matches no one, so a stray `@` in a sentence never gets in
 * the way of Enter.
 */
export function MentionPicker({
  businessId,
  query,
  anchor,
  onPick,
  onDismiss,
  keyHandlerRef,
  onStateChange,
}: Props): ReactElement | null {
  const { members, fetching, error } = useDiscussionMembers(businessId);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  // cmdk gives its list and its options ids of its own; the text box points at them. The list
  // mounts a moment after the picker does, in the popover's portal, so a ref callback sees it.
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const listRef = useCallback((node: HTMLDivElement | null) => setList(node), []);
  const [activeOptionId, setActiveOptionId] = useState<string | null>(null);

  const matches = useMemo(() => (members ? filterMembers(members, query) : []), [members, query]);
  const active = matches.find(member => member.userId === highlighted) ?? matches[0];

  const hidden = members !== undefined && matches.length === 0 && query.trim() !== '';
  const open = !hidden;

  // The list can only be moved through when it has options.
  const handleKey: MentionKeyHandler = event => {
    if (!open || event.nativeEvent.isComposing) {
      return false;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      onDismiss();
      return true;
    }
    if (matches.length === 0 || event.altKey || event.ctrlKey || event.metaKey) {
      return false;
    }
    const index = active ? matches.indexOf(active) : 0;
    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault();
        setHighlighted(matches[(index + 1) % matches.length]!.userId);
        return true;
      }
      case 'ArrowUp': {
        event.preventDefault();
        setHighlighted(matches[(index - 1 + matches.length) % matches.length]!.userId);
        return true;
      }
      case 'Enter':
      case 'Tab': {
        if (event.shiftKey || !active) {
          return false;
        }
        event.preventDefault();
        onPick(active);
        return true;
      }
      default: {
        return false;
      }
    }
  };

  // The text box calls whatever is here; it is replaced with each render, so it sees the list as
  // it is.
  useEffect(() => {
    keyHandlerRef.current = handleKey;
  });
  useEffect(
    () => () => {
      keyHandlerRef.current = null;
    },
    [keyHandlerRef],
  );

  // The options are in the order of `matches`, so the active one is read off the page by its place.
  const listId = list?.id || null;
  const activeIndex = active ? matches.indexOf(active) : -1;
  useEffect(() => {
    const option = activeIndex === -1 ? null : list?.querySelectorAll('[cmdk-item]')[activeIndex];
    setActiveOptionId(option?.id || null);
  }, [list, activeIndex, matches]);

  useEffect(() => {
    onStateChange({ open, listId, activeOptionId: open ? activeOptionId : null });
  }, [open, listId, activeOptionId, onStateChange]);
  useEffect(
    () => () => onStateChange({ open: false, listId: null, activeOptionId: null }),
    [onStateChange],
  );

  let body: ReactElement;
  if (!members) {
    body = (
      <p
        className={`px-3 py-2 text-sm ${error ? 'text-destructive' : 'text-muted-foreground'}`}
        role={error ? 'alert' : 'status'}
        data-mention-status
      >
        {error
          ? t('Could not load the people to mention.')
          : fetching
            ? t('Loading people…')
            : null}
      </p>
    );
  } else if (matches.length === 0) {
    body = (
      <p className="px-3 py-2 text-sm text-muted-foreground" data-mention-status>
        {t('No one to mention here.')}
      </p>
    );
  } else {
    body = (
      <Command
        shouldFilter={false}
        value={active?.userId ?? ''}
        onValueChange={value => setHighlighted(value)}
        label={t('People to mention')}
      >
        <CommandList ref={listRef}>
          {matches.map(member => (
            <CommandItem
              key={member.userId}
              value={member.userId}
              onSelect={() => onPick(member)}
              data-mention-option
            >
              {member.name}
            </CommandItem>
          ))}
        </CommandList>
      </Command>
    );
  }

  return (
    <Popover open={open}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        align="start"
        className="w-64 p-1"
        // Focus stays in the text box, and so does its selection: a press on the list is not
        // a press elsewhere.
        onOpenAutoFocus={event => event.preventDefault()}
        onCloseAutoFocus={event => event.preventDefault()}
        onMouseDown={event => event.preventDefault()}
        onInteractOutside={event => {
          if (event.target instanceof Node && anchor.current?.contains(event.target)) {
            event.preventDefault();
          }
        }}
        onEscapeKeyDown={event => {
          event.preventDefault();
          onDismiss();
        }}
        data-mention-picker
      >
        {body}
      </PopoverContent>
    </Popover>
  );
}
