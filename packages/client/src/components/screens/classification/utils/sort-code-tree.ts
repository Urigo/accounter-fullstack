import { getIrsCodeName } from '../../../../helpers/irs-codes.js';
import { t } from '../../../../i18n/index.js';
import type { ClassificationNode, ClassificationSortCode } from './types.js';

export const SORT_UNKNOWN_NODE_ID = 'sort-unknown';

export function buildSortCodeTree(
  sortCodes: readonly ClassificationSortCode[],
): ClassificationNode[] {
  const nodes: ClassificationNode[] = [
    { id: SORT_UNKNOWN_NODE_ID, parentId: null, label: t('Unknown sort codes'), kind: 'invalid' },
  ];
  for (const sc of [...sortCodes].sort((a, b) => a.key - b.key)) {
    let hint: string | undefined;
    if (sc.defaultIrsCode != null) {
      const name = getIrsCodeName(sc.defaultIrsCode);
      hint = name
        ? t('IRS {code} · {name}', { code: sc.defaultIrsCode, name })
        : t('IRS {code}', { code: sc.defaultIrsCode });
    }
    nodes.push({
      id: `sort:${sc.key}`,
      parentId: null,
      code: sc.key,
      assignCode: sc.key,
      label: sc.name ? `${sc.key} — ${sc.name}` : String(sc.key),
      hint,
      kind: 'target',
    });
  }
  return nodes;
}
