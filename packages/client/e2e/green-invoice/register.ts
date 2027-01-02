/**
 * Keeps the server under test from issuing or storing anything for real: Green Invoice and the file
 * storage are replaced before the server loads them.
 *
 *   node --import ../client/e2e/green-invoice/register.ts dist/index.js
 *
 * Node runs this file itself, and only strips its types: an import of another file would have to
 * name it as it is, with `.ts`.
 */
import { randomUUID } from 'node:crypto';
import { createRequire, registerHooks } from 'node:module';

const PACKAGE = '@accounter/green-invoice-graphql';
const REPLACEMENT = new URL('client.ts', import.meta.url).href;

registerHooks({
  resolve: (specifier, context, nextResolve) =>
    nextResolve(
      specifier === PACKAGE && context.parentURL !== REPLACEMENT ? REPLACEMENT : specifier,
      context,
    ),
});

/** Where the server finds what was uploaded: the address of a file, without its ending. */
const STORED = 'https://res.cloudinary.com/e2e/image/upload/v1';
/** The files that were uploaded, by address. Empty again with each run. */
const files = new Map<string, Response>();

const serverRequire = createRequire(new URL('../../../server/package.json', import.meta.url));
serverRequire('cloudinary').v2.uploader.upload = async (source: string) => {
  const publicId = randomUUID();
  const address = `${STORED}/${publicId}.png`;
  // Green Invoice's documents come as links, and the stand-in for it has no files.
  files.set(address, source.startsWith('data:') ? await fetch(source) : new Response('a file'));
  return { secure_url: address, public_id: publicId, resource_type: 'image' };
};

const fetchElsewhere = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const address = input instanceof Request ? input.url : String(input);
  if (!address.startsWith('https://res.cloudinary.com/')) {
    return fetchElsewhere(input, init);
  }
  // A picture is its own first page, and has no other.
  const file = files.get(address.replace(/\.jpg$/, '.png'));
  return file?.clone() ?? new Response(null, { status: 404 });
};
