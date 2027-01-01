/**
 * Keeps the server under test from issuing anything for real: Green Invoice and the file storage
 * are replaced before the server loads them.
 *
 *   node --import ../client/e2e/green-invoice/register.ts dist/index.js
 *
 * Node runs this file itself, and only strips its types: an import of another file would have to
 * name it as it is, with `.ts`.
 */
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

const serverRequire = createRequire(new URL('../../../server/package.json', import.meta.url));
serverRequire('cloudinary').v2.uploader.upload = async (fileUrl: string) => ({
  secure_url: fileUrl,
  public_id: fileUrl,
  resource_type: 'image',
});
