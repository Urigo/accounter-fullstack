import { useState, type ReactElement } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
} from '../accounter.js';

/** Asks for the one-time code a bank sent, naming whose it is. */
export function OtpDialog({
  bank,
  source,
  onSubmit,
  onClose,
}: {
  bank: string;
  /** What the user calls the login, when that is more than the bank's name. */
  source: string | null;
  onSubmit: (otp: string) => void;
  onClose: () => void;
}): ReactElement {
  const [otp, setOtp] = useState('');
  const code = otp.trim();

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="sm:max-w-[420px]" showCloseButton={false}>
        <form
          className="grid gap-5"
          onSubmit={event => {
            event.preventDefault();
            if (code) onSubmit(code);
          }}
        >
          <DialogHeader>
            <DialogTitle>Enter the code from {bank}</DialogTitle>
            <DialogDescription>
              The bank sent a one-time code to finish signing in{source && <> to {source}</>}. The
              run waits up to five minutes for it.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="otp">One-time code</FieldLabel>
            <Input
              id="otp"
              className="hc-code h-11 text-center text-lg tracking-[0.3em]"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              value={otp}
              onChange={event => setOtp(event.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Not now
            </Button>
            <Button type="submit" disabled={!code}>
              Send code
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
