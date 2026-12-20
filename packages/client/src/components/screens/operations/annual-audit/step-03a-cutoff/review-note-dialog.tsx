import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Button } from '../../../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/dialog.js';
import { Label } from '../../../../ui/label.js';
import { Textarea } from '../../../../ui/textarea.js';

/** Asks for the note a bill is dismissed with, or a swing acknowledged with. */
export function ReviewNoteDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  saving,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  saving: boolean;
  onConfirm: (note: string) => void;
}): ReactElement {
  const [note, setNote] = useState('');
  useEffect(() => {
    if (open) setNote('');
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription asChild>
            <div>{description}</div>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="cutoff-review-note">Note (required)</Label>
          <Textarea
            id="cutoff-review-note"
            value={note}
            onChange={event => setNote(event.target.value)}
            rows={3}
            placeholder="Why..."
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={saving || !note.trim()} onClick={() => onConfirm(note.trim())}>
            {saving ? 'Saving...' : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
