import type { ReactElement } from 'react';
import { FileSignature } from 'lucide-react';
import { Link } from 'react-router';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';

/**
 * Opens the printable form for signature of a report, beside the button that downloads its file.
 * Disabled, like the download, while the report has errors that block the file: `disabled`.
 */
export function FormForSignatureButton({
  href,
  disabled,
}: {
  href: string;
  disabled: boolean;
}): ReactElement {
  const content = (
    <>
      <FileSignature className="size-4" />
      {t('Form for signature')}
    </>
  );
  return disabled ? (
    <Button variant="outline" disabled>
      {content}
    </Button>
  ) : (
    <Button variant="outline" asChild>
      <Link to={href} data-testid="form-for-signature-link">
        {content}
      </Link>
    </Button>
  );
}
