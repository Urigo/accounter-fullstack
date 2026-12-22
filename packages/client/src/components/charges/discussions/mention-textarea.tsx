import {
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ComponentProps,
  type KeyboardEvent,
  type ReactElement,
  type SyntheticEvent,
} from 'react';
import { Textarea } from '@/components/ui/textarea.js';
import {
  findMentionQuery,
  insertMention,
  type DiscussionMember,
  type MentionQuery,
} from './discussion-mentions.js';
import {
  MentionPicker,
  type MentionKeyHandler,
  type MentionPickerState,
} from './mention-picker.js';

type Props = Omit<
  ComponentProps<typeof Textarea>,
  'value' | 'onChange' | 'defaultValue' | 'role' | 'ref'
> & {
  value: string;
  onValueChange: (value: string) => void;
  /** The business whose members can be mentioned: the business of the discussion being written. */
  businessId: string;
};

/**
 * A text box where typing `@` (at the start of a word) opens a list of the business's members, and
 * picking one writes its mention token, `@[Name](user:<uuid>)`, in place of what was typed after
 * the `@` (C4). Meant for every box that writes a message: the composer, the reply box and,
 * later, the edit box. The list is fetched when it first opens.
 *
 * While the list is open it takes the arrow keys, Enter, Tab and Escape; every other key, and
 * every key while it is closed, reaches `onKeyDown` as usual.
 */
export function MentionTextarea({
  value,
  onValueChange,
  businessId,
  onKeyDown,
  onBlur,
  onFocus,
  ...textareaProps
}: Props): ReactElement {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const keyHandlerRef = useRef<MentionKeyHandler | null>(null);
  // Where the caret is, while the box has focus.
  const [caret, setCaret] = useState<number | null>(null);
  // The `@` the writer closed the list on with Escape: it stays closed until another one is typed.
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [pickerState, setPickerState] = useState<MentionPickerState>({
    open: false,
    listId: null,
    activeOptionId: null,
  });
  // Where the caret goes once the text a pick wrote has arrived.
  const nextCaret = useRef<number | null>(null);

  const mention: MentionQuery | null =
    caret === null || textareaProps.disabled ? null : findMentionQuery(value, caret);
  const showPicker = mention !== null && mention.start !== dismissedAt;

  useLayoutEffect(() => {
    const target = nextCaret.current;
    const textarea = textareaRef.current;
    if (target !== null && textarea) {
      nextCaret.current = null;
      textarea.setSelectionRange(target, target);
      setCaret(target);
    }
  }, [value]);

  const readCaret = (event: SyntheticEvent<HTMLTextAreaElement>): void => {
    setCaret(event.currentTarget.selectionStart);
  };

  const pick = (member: DiscussionMember): void => {
    if (mention === null || caret === null) {
      return;
    }
    const inserted = insertMention(value, mention, caret, member);
    nextCaret.current = inserted.caret;
    onValueChange(inserted.text);
    textareaRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (showPicker && keyHandlerRef.current?.(event)) {
      return;
    }
    onKeyDown?.(event);
  };

  return (
    <>
      <Textarea
        {...textareaProps}
        ref={textareaRef}
        value={value}
        onChange={(event: ChangeEvent<HTMLTextAreaElement>) => {
          onValueChange(event.target.value);
          readCaret(event);
          // Closed with Escape, the list stays closed while the writer goes on typing after that
          // `@`; once it is gone, or another one is typed, it opens again.
          const typed = findMentionQuery(event.target.value, event.target.selectionStart);
          if (typed?.start !== dismissedAt) {
            setDismissedAt(null);
          }
        }}
        onSelect={readCaret}
        onFocus={event => {
          readCaret(event);
          onFocus?.(event);
        }}
        onBlur={event => {
          setCaret(null);
          onBlur?.(event);
        }}
        onKeyDown={handleKeyDown}
        role="combobox"
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-expanded={showPicker && pickerState.open}
        aria-controls={showPicker ? (pickerState.listId ?? undefined) : undefined}
        aria-activedescendant={
          showPicker && pickerState.open ? (pickerState.activeOptionId ?? undefined) : undefined
        }
        data-mention-textarea
      />
      {showPicker && (
        <MentionPicker
          businessId={businessId}
          query={mention.query}
          anchor={textareaRef}
          onPick={pick}
          onDismiss={() => setDismissedAt(mention.start)}
          keyHandlerRef={keyHandlerRef}
          onStateChange={setPickerState}
        />
      )}
    </>
  );
}
