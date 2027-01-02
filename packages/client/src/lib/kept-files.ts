/**
 * The addresses at which Accounter opens a file that it keeps, as the server writes them
 * (`packages/server/src/files/file-address.ts`): `/files/<id>`, and `/files/<id>/pages/1` for a
 * picture of its first page. Nobody but those who may see the file can open them.
 */
const KEPT_FILE = /^https?:\/\/[^/]+\/files\/[\da-f-]{36}(?=[/?]|$)/i;
const FIRST_PAGE = /^(https?:\/\/[^/]+\/files\/[\da-f-]{36})\/pages\/1(\?.*)?$/i;

/** Whether an address is that of a file that Accounter keeps, and not a link to one elsewhere. */
export function isKeptFile(address: string | URL | null | undefined): boolean {
  return !!address && KEPT_FILE.test(address.toString());
}

/** The address of another page of the same file. Null when `firstPage` is not a page of ours. */
export function keptFilePage(firstPage: string, page: number): string | null {
  const [, file, query = ''] = FIRST_PAGE.exec(firstPage) ?? [];
  return file ? `${file}/pages/${page}${query}` : null;
}

/** The address of the file itself. Null when `firstPage` is not a page of ours. */
export function keptFileOf(firstPage: string): string | null {
  const [, file, query = ''] = FIRST_PAGE.exec(firstPage) ?? [];
  return file ? `${file}${query}` : null;
}
