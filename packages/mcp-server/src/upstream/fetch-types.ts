/**
 * Names for the fetch types that only the DOM lib declares. Node.js provides the values (`fetch`,
 * `Blob`), and these derive their types from Node's own declarations, so the package needs no DOM
 * lib.
 */
export type FetchBody = NonNullable<RequestInit['body']>;
export type FetchInput = Parameters<typeof fetch>[0];
export type BlobPart = NonNullable<ConstructorParameters<typeof Blob>[0]>[number];
