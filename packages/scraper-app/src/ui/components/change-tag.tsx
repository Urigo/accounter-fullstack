import type { ReactElement } from 'react';
import type { VaultChangeItem } from '../../shared/types.js';
import { useVaultChanges } from '../contexts/vault-context.js';
import { changeFor } from '../lib/change-labels.js';
import { Tag } from './honeycomb.js';

/** Marks something the user added or edited since the vault file was last saved. */
export function ChangeTag({
  section,
  id,
}: {
  section: VaultChangeItem['section'];
  id: string;
}): ReactElement | null {
  const kind = changeFor(useVaultChanges(), section, id);
  if (kind !== 'added' && kind !== 'edited') return null;
  return <Tag tone="accent">{kind === 'added' ? 'New' : 'Edited'}, not saved</Tag>;
}
