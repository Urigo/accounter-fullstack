import type { ReactElement } from 'react';
import { direction, t } from '../../../../i18n/index.js';

/** What is signed when the 6111 is transmitted: not this form (the authority's 2025 guide, p. 4-5) */
export function Shaam6111SigningNote(): ReactElement {
  return (
    <p className="text-sm text-muted-foreground" dir={direction} data-testid="signing-note">
      {t(
        'When form 6111 is sent online, the form itself is not attached to the annual return. What the company and whoever prepared the return sign and attach is the page with the barcode that you get after sending it.',
      )}
    </p>
  );
}
