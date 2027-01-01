import { useState, type ReactElement } from 'react';
import { Check, Copy } from 'lucide-react';
import { writeToClipboard } from '../../helpers/clipboard.js';
import { t } from '../../i18n/index.js';
import { cn } from '../../lib/utils.js';
import { Button } from '../ui/button.js';

/** What to say where the codes are shown, which is once. */
export const KEEP_RECOVERY_CODES = {
  title: t('Keep your recovery codes'),
  description: t(
    'Each one stands in for your second step once, such as when your phone is lost. Keep them somewhere safe, and not only on your phone: they are not shown again.',
  ),
};

export function RecoveryCodeList({
  codes,
  className,
}: {
  codes: readonly string[];
  className?: string;
}): ReactElement {
  return (
    <ul
      dir="ltr"
      aria-label={t('Recovery codes')}
      className={cn(
        'grid gap-2 rounded-md border bg-muted p-4 text-center font-mono text-sm',
        className,
      )}
    >
      {codes.map(code => (
        <li key={code}>{code}</li>
      ))}
    </ul>
  );
}

export function CopyRecoveryCodes({
  codes,
  className,
}: {
  codes: readonly string[];
  className?: string;
}): ReactElement {
  const [isCopied, setIsCopied] = useState(false);

  return (
    <Button
      variant="outline"
      className={className}
      onClick={() => {
        writeToClipboard(codes.join('\n'));
        setIsCopied(true);
      }}
    >
      {isCopied ? <Check className="size-4" /> : <Copy className="size-4" />}
      {isCopied ? t('Copied') : t('Copy')}
    </Button>
  );
}
