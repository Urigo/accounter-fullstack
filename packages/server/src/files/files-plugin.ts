import { GraphQLError } from 'graphql';
import type { Plugin } from 'graphql-yoga';
import { clientInfoOf } from '../auth/client-info.js';
import type { DBProvider } from '../modules/app-providers/db.provider.js';
import { AuthContextProvider } from '../modules/auth/providers/auth-context.provider.js';
import { getLogger, serializeError } from '../observability/log.js';
import { findCredentials } from '../plugins/auth-plugin.js';
import type { Environment } from '../shared/types/index.js';
import { FileLinks, LINK_PARAMETER, pathOf, readPath, type FileAddress } from './file-address.js';
import { fileAccessOf, findFile, type FileAccess, type KeptFile } from './find-file.js';
import { openFile, PICTURES_VERSION } from './open-file.js';
import { receiveFile } from './receive-file.js';

const { log } = getLogger(import.meta.url);

/**
 * What a browser shows by itself. Anything else may be a page with a script, which would run as one
 * of ours, so it is only ever downloaded.
 */
const SHOWN: ReadonlySet<string> = new Set([
  'application/pdf',
  'image/avif',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

/** In both languages of the web app, as a browser shows them by themselves, outside of it. */
const REFUSALS = {
  SIGNED_OUT: [401, 'Sign in to Accounter to open this file.', 'יש להתחבר כדי לפתוח את הקובץ'],
  NOT_FOUND: [
    404,
    'There is no such file, or you may not open it.',
    'אין קובץ כזה, או שאין לכם הרשאה לפתוח אותו',
  ],
  UNAVAILABLE: [
    503,
    'The file could not be opened. Try again in a minute.',
    'לא ניתן היה לפתוח את הקובץ. נסו שוב בעוד דקה',
  ],
} as const;

const ENDING = /\.[a-z\d]{1,8}$/i;

/** What the storage found a file to be decides its ending, whatever it was called. */
const ENDINGS: Readonly<Record<string, string>> = {
  'application/pdf': '.pdf',
  'image/avif': '.avif',
  'image/gif': '.gif',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/tiff': '.tiff',
  'image/webp': '.webp',
};

/**
 * Endings that a file of another kind may have: those of documents, and not of programs. Somebody
 * outside sent the file and named it, and whoever downloads it takes it for ours.
 */
const DOCUMENT_ENDINGS: ReadonlySet<string> = new Set([
  ...Object.values(ENDINGS),
  '.csv',
  '.doc',
  '.docx',
  '.jpeg',
  '.ods',
  '.odt',
  '.rtf',
  '.tif',
  '.txt',
  '.xls',
  '.xlsx',
  '.xml',
]);

/**
 * `GET /files/<id>` opens a file that Accounter keeps, such as an invoice, and
 * `GET /files/<id>/pages/<n>` a picture of one of its pages. Nobody else knows where the file is
 * kept: it comes through here, for somebody who may see it.
 *
 * That is who is signed in, or has an access token, and reads the books of the file's business or
 * sees the receipt as an employee (`findFile`); and whoever has a link that was made for this file a
 * few minutes ago (`FileLinks`).
 *
 * `POST /files/<id>` takes a new file, from whoever has a link that was made for that.
 */
export function filesPlugin(
  env: Environment,
  db: DBProvider,
  { open = openFile }: { open?: typeof openFile } = {},
): Plugin {
  const links = new FileLinks(env.credentialsEncryptionKey);
  const uploads = new FileLinks(env.credentialsEncryptionKey, 'upload');

  async function accessOf(
    request: Request,
    serverContext: unknown,
    fileId: string,
  ): Promise<(FileAccess & { via: 'link' | 'access' }) | null> {
    const token = new URL(request.url).searchParams.get(LINK_PARAMETER);
    const link = token && links.read(token, fileId);
    if (link) {
      return { userId: link.userId, books: [link.businessId], employers: [], via: 'link' };
    }
    const { rawAuth } = await findCredentials(request, db.pool, {
      allowDevAuth: env.devAuth.enabled,
      signIn: env.signIn,
      originOptional: true,
    });
    const context = { ...(serverContext as GraphQLModules.GlobalContext), request };
    const auth = new AuthContextProvider(env, rawAuth, db, context);
    const caller = await auth.getAuthContext();
    // Somebody can be signed in and belong to no business. Signing in again would not help them.
    const userId = caller?.user?.userId ?? (await auth.getCallerIdentity())?.userId;
    return userId ? { ...fileAccessOf(userId, caller?.memberships), via: 'access' } : null;
  }

  async function answer(
    request: Request,
    serverContext: unknown,
    { fileId, page }: FileAddress,
  ): Promise<Response> {
    const access = await accessOf(request, serverContext, fileId);
    if (!access) {
      return env.signIn && request.headers.get('sec-fetch-mode') === 'navigate'
        ? toSignIn(env.signIn.frontendUrl, fileId)
        : refuse('SIGNED_OUT');
    }
    const { userId, via } = access;
    const { ipAddress } = clientInfoOf(request, serverContext);
    const file = await findFile(db, fileId, access);
    if (!file) {
      log('info', 'file-refused', { fileId, userId, ipAddress });
      return refuse('NOT_FOUND');
    }

    // What a browser may have already. A file never changes, but one that has moved can be another
    // one for it: of some, all that was known at Cloudinary was the address of a picture.
    const version = `${fileId}-${file.storage}${page === null ? '' : `-${page}-${PICTURES_VERSION}`}`;
    const headers = {
      // Asked for again each time, as the person may have signed out, or lost their access.
      'cache-control': 'private, no-cache',
      etag: `"${version}"`,
      'referrer-policy': 'no-referrer',
      'cross-origin-resource-policy': 'same-site',
    };
    const opened = { fileId, page, businessId: file.ownerId, userId, via, ipAddress };
    if (request.headers.get('if-none-match')?.includes(headers.etag)) {
      log('info', 'file-opened', opened);
      return new Response(null, { status: 304, headers });
    }
    const content = await open(env, file, page, { signal: signalOf(request) });
    if (!content) {
      // A file may have fewer pages than somebody asks for, but the file itself has to be there.
      if (page === null) {
        log('error', 'file-missing', { fileId, businessId: file.ownerId });
      }
      return refuse('NOT_FOUND');
    }
    log('info', 'file-opened', opened);
    const isShown = SHOWN.has(content.contentType);
    return new Response(content.body, {
      headers: {
        ...headers,
        'content-type': isShown ? content.contentType : 'application/octet-stream',
        ...(content.size === null ? {} : { 'content-length': String(content.size) }),
        'content-disposition': `${isShown ? 'inline' : 'attachment'}; ${namesOf(file, page, content.contentType)}`,
        'x-content-type-options': 'nosniff',
      },
    });
  }

  return {
    async onRequest({ request, url, serverContext, endResponse }) {
      const address = readPath(url.pathname);
      const isUpload = request.method === 'POST' && address?.page === null;
      if (!address || (request.method !== 'GET' && !isUpload)) {
        return;
      }
      if (isUpload) {
        endResponse(await receiveFile(env, db, uploads, request, serverContext, address.fileId));
        return;
      }
      endResponse(
        await answer(request, serverContext, address).catch(error => {
          const code = error instanceof GraphQLError ? error.extensions.code : null;
          if (code === 'UNAUTHENTICATED') {
            return refuse('SIGNED_OUT');
          }
          if (code === 'FORBIDDEN') {
            return refuse('NOT_FOUND');
          }
          if (!request.signal.aborted) {
            log('error', 'file-not-opened', { ...address, error: serializeError(error) });
          }
          return refuse('UNAVAILABLE');
        }),
      );
    },
  };
}

/** Ends with the request. Its own signal is of a class of Yoga's, which `AbortSignal.any` refuses. */
function signalOf({ signal }: Request): AbortSignal {
  const ended = new AbortController();
  signal.addEventListener('abort', () => ended.abort(), { once: true });
  if (signal.aborted) {
    ended.abort();
  }
  return ended.signal;
}

/**
 * What to call the file when it is saved. A browser takes its own name. Programs such as curl read
 * only `filename`, which is its id: somebody outside chose the name, and would choose with it what a
 * program writes to a disk.
 */
function namesOf(
  { id, name, storageKey, movedFrom }: KeptFile,
  page: number | null,
  contentType: string,
): string {
  const recorded = movedFrom ?? storageKey;
  const address = URL.canParse(recorded) ? new URL(recorded).pathname : '';
  const [given, stored] = [name ?? '', address].map(text => {
    const ending = ENDING.exec(text)?.[0] ?? '';
    return DOCUMENT_ENDINGS.has(ending.toLowerCase()) ? ending : '';
  }) as [string, string];
  const ending = page === null ? ENDINGS[contentType] || given || stored || '.bin' : `-${page}.jpg`;
  const stem = name ? name.slice(0, name.length - given.length) : id;
  const encoded = encodeURIComponent(stem + ending).replace(
    /['()*]/g,
    character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `filename="${id}${ending}"; filename*=UTF-8''${encoded}`;
}

/** To the web app's sign-in page, which leads back here. */
function toSignIn(frontendUrl: string, fileId: string): Response {
  const address = new URL('/login', frontendUrl);
  // `reauth`: the web app may not know yet that the session is over, and would skip the page.
  address.searchParams.set('reauth', '1');
  address.searchParams.set('returnTo', pathOf({ fileId, page: null }));
  return new Response(null, {
    status: 303,
    headers: { location: address.href, 'cache-control': 'no-store' },
  });
}

function refuse(reason: keyof typeof REFUSALS): Response {
  const [status, ...texts] = REFUSALS[reason];
  return new Response(texts.join('\n\n'), {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}
