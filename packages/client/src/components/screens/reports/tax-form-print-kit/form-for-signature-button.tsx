import type { ReactElement } from 'react';
import { FileSignature } from 'lucide-react';
import { Link } from 'react-router';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';

/**
 * Opens the printable form for signature of a report, beside the button that downloads its file.
 * Disabled, like the download, while the report has errors that block the file: `disabledReason`
 * says so.
 */
export function FormForSignatureButton({
  href,
  disabledReason,
}: {
  href: string;
  disabledReason?: string;
}): ReactElement {
  const content = (
    <>
      <FileSignature className="size-4" />
      {t('Form for signature')}
    </>
  );
  // The title sits on a wrapper: a disabled button has `pointer-events: none` and never shows it
  return disabledReason ? (
    <span title={disabledReason}>
      <Button variant="outline" disabled>
        {content}
      </Button>
    </span>
  ) : (
    <Button variant="outline" asChild>
      <Link to={href} data-testid="form-for-signature-link">
        {content}
      </Link>
    </Button>
  );
}
