const UNIQUE_VIOLATION = '23505';

/** Whether the database refused a row because one with the same key is there already */
export function isUniqueViolation(error: unknown): boolean {
  const { code, cause } = (error ?? {}) as { code?: string; cause?: { code?: string } | null };
  return code === UNIQUE_VIOLATION || cause?.code === UNIQUE_VIOLATION;
}
