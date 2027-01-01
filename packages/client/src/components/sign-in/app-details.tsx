import type { ReactElement } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { t } from '../../i18n/index.js';
import type { NewAuthenticatorApp } from '../../lib/auth-api.js';
import { CopyField } from '../common/copy-field.js';
import { Button } from '../ui/button.js';

/**
 * What an authenticator app needs, in three ways: to scan, to open on the phone itself, and to type
 * in.
 */
export function AppDetails({ app }: { app: NewAuthenticatorApp }): ReactElement {
  return (
    <div className="space-y-4">
      {/* White around it in the dark theme too, or no camera finds its edge. */}
      <QRCodeSVG
        value={app.address}
        title={t('QR code for your authenticator app')}
        size={192}
        marginSize={4}
        className="mx-auto rounded-md"
      />
      <Button variant="link" className="w-full sm:hidden" asChild>
        <a href={app.address}>{t('Open in the app on this phone')}</a>
      </Button>
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          {t('Cannot scan it? Type this key into the app:')}
        </p>
        <CopyField value={app.secret} label={t('Key for the app')} />
      </div>
    </div>
  );
}
