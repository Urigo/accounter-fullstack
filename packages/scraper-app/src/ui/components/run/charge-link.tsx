import type { ReactElement } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useVaultData } from '../../contexts/vault-data.js';
import { buildChargeUrl } from '../../lib/accounter-link.js';
import { TextLink } from '../text-link.js';

/**
 * Opens the charge a scraped row is in, in Accounter. Nothing when the row is in no charge (a
 * SWIFT message, a security) or the settings have no usable Accounter address.
 */
export function ChargeLink({
  chargeId,
}: {
  chargeId: string | null | undefined;
}): ReactElement | null {
  const accounterWebUrl = useVaultData().settings?.accounterWebUrl;
  const href = chargeId && accounterWebUrl ? buildChargeUrl(accounterWebUrl, chargeId) : null;
  if (!href) return null;
  return (
    <TextLink
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title="Open the charge in Accounter"
      className="inline-flex items-center gap-0.5 whitespace-nowrap"
    >
      Charge
      <ArrowUpRight className="size-3.5" aria-hidden="true" />
    </TextLink>
  );
}
