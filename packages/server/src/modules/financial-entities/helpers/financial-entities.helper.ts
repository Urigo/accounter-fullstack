export function hasFinancialEntitiesCoreProperties(proto: object): boolean {
  const keys = Object.keys(proto);
  return (
    keys.includes('name') ||
    keys.includes('sortCode') ||
    keys.includes('irsCode') ||
    keys.includes('isActive')
  );
}

/**
 * The IRS code parameters of `updateFinancialEntity` for an update's `irsCode` field. An omitted
 * field keeps the stored IRS code. An explicit `null` clears it, so the entity follows its sort
 * code's default IRS code again. A number replaces it.
 */
export function irsCodeUpdateParams(fields: { irsCode?: number | null }): {
  irsCode: number | null;
  clearIrsCode: boolean;
} {
  return { irsCode: fields.irsCode ?? null, clearIrsCode: fields.irsCode === null };
}
