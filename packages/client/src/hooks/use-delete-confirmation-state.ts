import { useCallback, useState, type Dispatch, type SetStateAction } from 'react';

type DeleteConfirmationState<TChanged> = {
  open: boolean;
  /** Opens or closes the dialog; closing it forgets what {@link askAgain} was given */
  setOpen: Dispatch<SetStateAction<boolean>>;
  /** What the server said changed since the dialog was first shown, while it asks again */
  changed: TChanged | null;
  /** Opens the dialog again, to show what changed and ask once more */
  askAgain: (changed: TChanged) => void;
};

/**
 * The open state of a delete confirmation that may have to ask again: when the server refuses the
 * delete because the item's discussions are not the number the dialog showed, the dialog opens
 * again with the server's number. Controlled when `open` and `setOpen` are given, as the hosts with
 * their own trigger (an actions menu) do.
 */
export function useDeleteConfirmationState<TChanged>(
  externalOpen?: boolean,
  setExternalOpen?: Dispatch<SetStateAction<boolean>>,
): DeleteConfirmationState<TChanged> {
  const [localOpen, setLocalOpen] = useState(false);
  const open = externalOpen ?? localOpen;
  const setRawOpen = setExternalOpen ?? setLocalOpen;
  const [changed, setChanged] = useState<TChanged | null>(null);

  const setOpen = useCallback<Dispatch<SetStateAction<boolean>>>(
    value => {
      const next = typeof value === 'function' ? value(open) : value;
      if (!next) {
        setChanged(null);
      }
      setRawOpen(next);
    },
    [open, setRawOpen],
  );

  const askAgain = useCallback(
    (value: TChanged) => {
      setChanged(() => value);
      setRawOpen(true);
    },
    [setRawOpen],
  );

  return { open, setOpen, changed, askAgain };
}
