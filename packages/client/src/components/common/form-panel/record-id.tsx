import type { ReactElement } from 'react';
import { Copy, Link } from 'lucide-react';
import { writeToClipboard } from '../../../helpers/index.js';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';

/** The id of the record a panel edits, with a button that copies it, or a link to its page. */
export function RecordId({ id, link }: { id: string; link?: string }): ReactElement {
  const label = link ? t('Copy link') : t('Copy ID');
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span dir="ltr" className="truncate font-mono text-xs text-hc-fg-3">
        {id}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-6"
        aria-label={label}
        title={label}
        onClick={() => void writeToClipboard(link ?? id)}
      >
        {link ? <Link className="size-3.5" /> : <Copy className="size-3.5" />}
      </Button>
    </span>
  );
}
