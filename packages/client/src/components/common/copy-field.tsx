import { useState, type ReactElement } from 'react';
import { Check, Copy } from 'lucide-react';
import { writeToClipboard } from '../../helpers/clipboard.js';
import { t } from '../../i18n/index.js';
import { Button } from '../ui/button.js';
import { Input } from '../ui/input.js';

/** Something to copy whole, such as a link or a key, with a button that does. */
export function CopyField({
  value,
  label,
  copyLabel = t('Copy'),
}: {
  value: string;
  /** What it is, for screen readers. */
  label: string;
  copyLabel?: string;
}): ReactElement {
  const [isCopied, setIsCopied] = useState(false);

  return (
    <div className="flex gap-2">
      <Input
        readOnly
        value={value}
        dir="ltr"
        aria-label={label}
        onFocus={event => event.currentTarget.select()}
      />
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          writeToClipboard(value);
          setIsCopied(true);
        }}
      >
        {isCopied ? <Check className="size-4" /> : <Copy className="size-4" />}
        {isCopied ? t('Copied') : copyLabel}
      </Button>
    </div>
  );
}
