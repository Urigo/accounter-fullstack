import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Button } from '@/components/ui/button.js';
import { Label } from '@/components/ui/label.js';
import { cn } from '@/lib/utils.js';
import { t } from '../../../i18n/index.js';
import { MentionTextarea } from './mention-textarea.js';

/** What the server accepts as the text of a message, after trimming. */
export const MAX_DISCUSSION_LENGTH = 10_000;

const numberFormatter = new Intl.NumberFormat('en-US');

/** Why a text cannot be sent, or null when it can. */
export function discussionTextError(text: string): string | null {
  const { length } = text.trim();
  if (length === 0) {
    return t('Write a message first.');
  }
  if (length > MAX_DISCUSSION_LENGTH) {
    return t('The message is too long: at most {max} characters.', {
      max: numberFormatter.format(MAX_DISCUSSION_LENGTH),
    });
  }
  return null;
}

type Props = {
  /** The business of the discussion: whose members `@` offers to mention. */
  businessId: string;
  /** Names the text box for assistive technology. */
  label: string;
  placeholder: string;
  submitLabel: string;
  /** The send button while the text is being saved. */
  pendingLabel?: string;
  /** Called with the trimmed text. Resolves to whether it was saved: the text is cleared then. */
  onSubmit: (content: string) => Promise<boolean>;
  /** Controls above the text box. */
  children?: ReactNode;
  /** Marks the form, for tests and for finding it on the page. */
  dataAttribute: string;
  compact?: boolean;
  /** The text the box starts with: the message being edited. */
  initialText?: string;
  /** Adds a Cancel button that calls this, for a box that can be closed without saving. */
  onCancel?: () => void;
};

/**
 * A text box with its send button, shared by the composer and the reply box. An empty or too long
 * text is refused here, with a message, before anything is sent. Cmd or Ctrl and Enter send. Typing
 * `@` offers the business's members to mention. The edit box is this form too, started with the
 * message's text and a Cancel button.
 */
export function DiscussionDraftForm({
  businessId,
  label,
  placeholder,
  submitLabel,
  pendingLabel = t('Sending…'),
  onSubmit,
  children,
  dataAttribute,
  compact = false,
  initialText = '',
  onCancel,
}: Props): ReactElement {
  const id = useId();
  const [text, setText] = useState(initialText);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const { length } = text.trim();
  const isOver = length > MAX_DISCUSSION_LENGTH;

  const send = async (): Promise<void> => {
    if (sendingRef.current) {
      return;
    }
    const problem = discussionTextError(text);
    setError(problem);
    if (problem) {
      return;
    }
    sendingRef.current = true;
    setSending(true);
    try {
      const saved = await onSubmit(text.trim());
      if (saved && mounted.current) {
        setText('');
      }
    } finally {
      sendingRef.current = false;
      if (mounted.current) {
        setSending(false);
      }
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <form
      noValidate
      className="flex flex-col gap-2"
      onSubmit={event => {
        event.preventDefault();
        void send();
      }}
      {...{ [dataAttribute]: '' }}
    >
      {children}
      <Label htmlFor={id} className="sr-only">
        {label}
      </Label>
      <MentionTextarea
        id={id}
        businessId={businessId}
        value={text}
        onValueChange={value => {
          setText(value);
          setError(null);
        }}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        disabled={sending}
        aria-invalid={error || isOver ? true : undefined}
        className={compact ? 'max-h-48 min-h-10' : 'max-h-48 min-h-20'}
        data-draft-text
      />
      <div className="flex items-center gap-2">
        <span
          className={cn(
            'text-xs tabular-nums',
            isOver ? 'font-medium text-destructive' : 'text-muted-foreground',
          )}
          data-draft-counter
        >
          {length > 0 &&
            `${numberFormatter.format(length)} / ${numberFormatter.format(MAX_DISCUSSION_LENGTH)}`}
        </span>
        {onCancel && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="ms-auto"
            disabled={sending}
            onClick={onCancel}
            data-draft-cancel
          >
            {t('Cancel')}
          </Button>
        )}
        <Button
          type="submit"
          size="sm"
          className={onCancel ? undefined : 'ms-auto'}
          disabled={sending}
        >
          {sending ? pendingLabel : submitLabel}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive" data-draft-error>
          {error}
        </p>
      )}
    </form>
  );
}
