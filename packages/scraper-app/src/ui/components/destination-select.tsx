import { useState, type ReactElement } from 'react';
import { toast } from 'sonner';
import { useVaultData } from '../contexts/vault-data.js';
import { businessOfAccount } from '../lib/account-destinations.js';
import { decideAccount, errorMessage, type VaultAccount } from '../lib/api.js';
import { accountName } from '../lib/sources.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from './accounter.js';

/** Not a business id: those are UUIDs. */
const IGNORE = 'ignore';

/** Where an account goes: the business it is uploaded to, or nowhere. */
export function DestinationSelect({ account }: { account: VaultAccount }): ReactElement {
  const { businesses, apply } = useVaultData();
  // Shown while it is saved. The control stays enabled meanwhile, or it would lose the focus.
  const [saving, setSaving] = useState<string | null>(null);

  const chosen =
    account.status === 'ignored' ? IGNORE : businessOfAccount(account, businesses ?? [])?.id;

  async function choose(value: string) {
    setSaving(value);
    try {
      const accounts = await decideAccount(
        account.id,
        value === IGNORE ? { status: 'ignored' } : { status: 'accepted', businessId: value },
      );
      apply({ accounts });
    } catch (error) {
      toast.error(errorMessage(error, 'Could not save where the account goes. Please try again.'));
    } finally {
      setSaving(current => (current === value ? null : current));
    }
  }

  return (
    <Select value={saving ?? chosen ?? ''} onValueChange={value => void choose(value)}>
      <SelectTrigger
        size="sm"
        className="w-56 max-w-full bg-hc-surface"
        aria-label={`Where ${accountName(account)} goes`}
      >
        <SelectValue placeholder="Choose where it goes" />
      </SelectTrigger>
      <SelectContent>
        {(businesses ?? []).map(business => (
          <SelectItem key={business.id} value={business.id}>
            {business.name}
          </SelectItem>
        ))}
        {(businesses?.length ?? 0) > 0 && <SelectSeparator />}
        <SelectItem value={IGNORE}>Don’t scrape it</SelectItem>
      </SelectContent>
    </Select>
  );
}
