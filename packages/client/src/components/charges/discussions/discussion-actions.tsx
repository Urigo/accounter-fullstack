import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button.js';
import {
  DiscussionContentState,
  DiscussionKind,
  type DiscussionViewFieldsFragment,
} from '../../../gql/graphql.js';
import { t } from '../../../i18n/index.js';
import { ConfirmationModal } from '../../common/modals/confirmation-modal.js';
import { DiscussionDraftForm } from './discussion-draft-form.js';

/**
 * What a member can do to a discussion and its messages. Each one resolves to whether it was done
 * (and the user was told when it was not); the discussions are read again by whoever passes them.
 */
export type DiscussionActions = {
  /** The business of the discussion: whose members `@` offers to mention in an edit. */
  businessId: string;
  onResolve: (discussionId: string) => Promise<boolean>;
  onReopen: (discussionId: string) => Promise<boolean>;
  onSetKind: (discussionId: string, kind: DiscussionKind) => Promise<boolean>;
  onEditMessage: (messageId: string, content: string) => Promise<boolean>;
  onRemoveMessage: (messageId: string) => Promise<boolean>;
};

type Discussion = Pick<DiscussionViewFieldsFragment, 'kind' | 'isOpen' | 'canChangeKind'>;
type Message = DiscussionViewFieldsFragment['messages'][number];

/** Which actions the API allows on a discussion (R1, R2, W5, W6). */
export function discussionActionsAllowed(discussion: Discussion): {
  resolve: boolean;
  reopen: boolean;
  /** The kind it can be changed to, when the reader started it; null otherwise. */
  changeKindTo: DiscussionKind | null;
} {
  const isIssue = discussion.kind === DiscussionKind.Issue;
  return {
    // Any member may resolve or reopen; a note is never open or resolved.
    resolve: isIssue && discussion.isOpen,
    reopen: isIssue && !discussion.isOpen,
    changeKindTo: discussion.canChangeKind
      ? isIssue
        ? DiscussionKind.Note
        : DiscussionKind.Issue
      : null,
  };
}

/** Whether the reader can edit or remove a message (E1, E2): theirs, and not removed already. */
export function canChangeMessage(
  message: Pick<Message, 'isMine' | 'contentState' | 'removedAt'>,
): boolean {
  return (
    message.isMine && message.contentState === DiscussionContentState.Shown && !message.removedAt
  );
}

/** Runs one action at a time: while one is in flight the others wait, and a repeat click is ignored. */
function useOneAtATime(): {
  busy: boolean;
  run: (action: () => Promise<unknown>) => Promise<void>;
} {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = async (action: () => Promise<unknown>): Promise<void> => {
    if (running.current) {
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      await action();
    } finally {
      running.current = false;
      if (mounted.current) {
        setBusy(false);
      }
    }
  };
  return { busy, run };
}

type DiscussionActionsBarProps = {
  discussionId: string;
  discussion: Discussion;
  actions: DiscussionActions;
};

/** Resolve or reopen an issue, and change a discussion between note and issue (R1, R2, W5). */
export function DiscussionActionsBar({
  discussionId,
  discussion,
  actions,
}: DiscussionActionsBarProps): ReactElement | null {
  const { busy, run } = useOneAtATime();
  const allowed = discussionActionsAllowed(discussion);

  if (!allowed.resolve && !allowed.reopen && !allowed.changeKindTo) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center gap-1" data-discussion-actions>
      {allowed.resolve && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void run(() => actions.onResolve(discussionId))}
          data-action="resolve"
        >
          {t('Resolve')}
        </Button>
      )}
      {allowed.reopen && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void run(() => actions.onReopen(discussionId))}
          data-action="reopen"
        >
          {t('Reopen')}
        </Button>
      )}
      {allowed.changeKindTo && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            const kind = allowed.changeKindTo;
            if (kind) {
              void run(() => actions.onSetKind(discussionId, kind));
            }
          }}
          data-action="change-kind"
          data-kind={allowed.changeKindTo}
        >
          {allowed.changeKindTo === DiscussionKind.Issue
            ? t('Make it an issue')
            : t('Make it a note')}
        </Button>
      )}
    </div>
  );
}

type MessageActionsProps = {
  message: Message;
  actions: DiscussionActions;
  /** Whether the message is being edited: its text box is open. */
  editing: boolean;
  onEdit: () => void;
};

/** Edit and Remove, on a message of the reader's own (E1, E2). Remove asks first. */
export function MessageActions({
  message,
  actions,
  editing,
  onEdit,
}: MessageActionsProps): ReactElement | null {
  const { busy, run } = useOneAtATime();
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);

  if (!canChangeMessage(message)) {
    return null;
  }
  return (
    <span className="ms-auto flex items-center gap-1" data-message-actions>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-6 px-2 text-xs"
        disabled={busy || editing}
        onClick={onEdit}
        data-action="edit"
      >
        <Pencil className="size-3" />
        {t('Edit')}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-6 px-2 text-xs"
        disabled={busy}
        onClick={() => setConfirmingRemoval(true)}
        data-action="remove"
      >
        <Trash2 className="size-3" />
        {t('Remove')}
      </Button>
      <ConfirmationModal
        open={confirmingRemoval}
        setOpen={setConfirmingRemoval}
        title={t('Remove this message?')}
        description={t(
          'Its text is erased for good and cannot be brought back. The replies stay, with a note that it was removed.',
        )}
        labels={{ cancel: t('Keep it'), confirm: t('Remove message') }}
        onConfirm={() => void run(() => actions.onRemoveMessage(message.id))}
      />
    </span>
  );
}

type MessageEditorProps = {
  message: Message;
  businessId: string;
  /** Saves the new text. Resolves to whether it was saved. */
  onSave: (messageId: string, content: string) => Promise<boolean>;
  onClose: () => void;
};

/**
 * The edit box of a message: its text, mentions included, in the box that writes messages, with
 * the same rules as writing one (trimmed, 1 to 10,000 characters). Saving the text it already has
 * sends nothing.
 */
export function MessageEditor({
  message,
  businessId,
  onSave,
  onClose,
}: MessageEditorProps): ReactElement {
  return (
    <DiscussionDraftForm
      businessId={businessId}
      label={t('Edit message')}
      placeholder={t('Edit message…')}
      submitLabel={t('Save')}
      pendingLabel={t('Saving…')}
      dataAttribute="data-message-edit"
      compact
      initialText={message.content ?? ''}
      onCancel={onClose}
      onSubmit={async content => {
        const saved =
          content === (message.content ?? '').trim() || (await onSave(message.id, content));
        if (saved) {
          onClose();
        }
        return saved;
      }}
    />
  );
}
