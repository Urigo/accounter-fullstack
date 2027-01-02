import { createHmac, hkdfSync } from 'node:crypto';
import { isSameSecret } from '../auth/secrets.js';

/**
 * Where the server opens a file that Accounter keeps: `/files/<id>`, and `/files/<id>/pages/<n>` for
 * a picture of one of its pages. Page 1 of a photo is the photo.
 */
export type FileAddress = { fileId: string; page: number | null };

const PATH =
  /^\/files\/([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})(?:\/pages\/([1-9]\d{0,3}))?$/i;

export function pathOf({ fileId, page }: FileAddress): string {
  return page === null ? `/files/${fileId}` : `/files/${fileId}/pages/${page}`;
}

export function readPath(pathname: string): FileAddress | null {
  const [, fileId, page] = PATH.exec(pathname) ?? [];
  return fileId ? { fileId: fileId.toLowerCase(), page: page ? Number(page) : null } : null;
}

/** The query parameters that hold a token: of a link that opens a file, and of one that takes it. */
export const LINK_PARAMETER = 'link';
export const UPLOAD_PARAMETER = 'upload';

/** What a link is made from: one file, for whom it was made, and until when it works. */
export type FileLink = {
  fileId: string;
  businessId: string;
  userId: string;
  expiresAt: Date;
  /** What the file has to be, for a link that takes it. */
  contentType?: string;
};

/**
 * Tokens for one file that work for whoever has them: to open it and the pictures of its pages, or
 * to send it in. They are for programs that cannot sign in, such as the shell of an AI assistant, so
 * they expire soon.
 *
 * A token is a MAC and not a stored record, so any instance of the server can check it. It works
 * until it expires, whatever happens to the access of the person it was made for.
 */
export class FileLinks {
  readonly #key: Buffer;

  /** `secret` has other uses too, so the key is derived from it, and another one for each purpose. */
  constructor(secret: string | Uint8Array, purpose: 'link' | 'upload' = 'link') {
    this.#key = Buffer.from(hkdfSync('sha256', secret, '', `accounter/file-${purpose}/v1`, 32));
  }

  public tokenOf({ fileId, businessId, userId, expiresAt, contentType }: FileLink): string {
    const claims = Buffer.from(
      JSON.stringify([
        Math.floor(expiresAt.getTime() / 1000),
        businessId,
        userId,
        ...(contentType ? [contentType] : []),
      ]),
    ).toString('base64url');
    return `${claims}.${this.#sign(fileId, claims)}`;
  }

  /** What a token was made from, or null for one that has expired or is not ours. */
  public read(token: string, fileId: string, now = Date.now()): FileLink | null {
    const [claims = '', signature = '', ...rest] = token.split('.');
    if (rest.length > 0 || !isSameSecret(signature, this.#sign(fileId, claims))) {
      return null;
    }
    const [expires, businessId, userId, contentType] = JSON.parse(
      Buffer.from(claims, 'base64url').toString('utf8'),
    ) as [number, string, string, string?];
    const expiresAt = new Date(expires * 1000);
    return expiresAt.getTime() > now
      ? { fileId, businessId, userId, expiresAt, ...(contentType ? { contentType } : {}) }
      : null;
  }

  #sign(fileId: string, claims: string): string {
    return createHmac('sha256', this.#key)
      .update(`${fileId.toLowerCase()}.${claims}`)
      .digest('base64url');
  }
}
