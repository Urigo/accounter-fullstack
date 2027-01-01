import { GraphQLError } from 'graphql';
import { readPath } from '../../../files/file-address.js';

/**
 * Cloudinary serves every file over `http` as well, and its `http` address is what most rows hold.
 */
const WITHOUT_ENCRYPTION = /^http:(?=\/\/res\.cloudinary\.com\/)/i;
const AT_CLOUDINARY = /^https?:\/\/res\.cloudinary\.com\//i;

/**
 * The address at which to open or fetch a stored file. Always an encrypted one for a file that we
 * keep at Cloudinary, whichever address was recorded. Any other address stays as it is: somebody
 * may have typed it in, and the server behind it may know only `http`.
 */
export function storedFileAddress(recorded: string | null | undefined): string | null {
  return recorded?.replace(WITHOUT_ENCRYPTION, 'https:') ?? null;
}

/**
 * Whether the recorded address of a file is at another server than our storage. For a document that
 * also has a file of ours, that is the invoicing provider, which issued it: its address opens the
 * original for the recipient too, and ours opens our copy.
 */
export function isElsewhere(recorded: string | null): recorded is string {
  return recorded !== null && !AT_CLOUDINARY.test(recorded);
}

/**
 * What to record when somebody gives an address for the file of a document, or for its picture. Null
 * leaves the recorded one.
 *
 * A document with a file of ours keeps it. That file is what the books rest on, and what a link
 * leads to can change or disappear. Only a link that is shown beside our file can be changed to
 * another one. Whoever sends back the address that they were shown changes nothing.
 */
export function addressToRecord(
  given: URL | string | null | undefined,
  { fileId, recorded }: { fileId: string | null; recorded: string | null },
): string | null {
  if (!given) {
    return null;
  }
  const address = given.toString();
  const isShown =
    [recorded, storedFileAddress(recorded)].includes(address) ||
    (fileId !== null &&
      URL.canParse(address) &&
      readPath(new URL(address).pathname)?.fileId === fileId);
  if (isShown) {
    return null;
  }
  if (fileId && !isElsewhere(recorded)) {
    throw new GraphQLError(
      'This document has its own file in Accounter, which a link cannot replace. Upload the other file as a new document instead.',
    );
  }
  return address;
}
