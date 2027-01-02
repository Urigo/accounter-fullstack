import DataLoader from 'dataloader';
import { GraphQLError } from 'graphql';
import { CONTEXT, Inject, Injectable, Optional, Scope } from 'graphql-modules';
import {
  _DOLLAR_defs_addClientRequest_Input,
  _DOLLAR_defs_Document,
  _DOLLAR_defs_getClientResponse,
  _DOLLAR_defs_updateClientRequest_Input,
  createGreenInvoiceSdk,
  updateClient_mutationMutationVariables,
  type Sdk,
} from '@accounter/green-invoice-graphql';
import { isRequestAbandoned } from '../../observability/abandoned-request.js';
import {
  getLogger,
  markLogged,
  scrubText,
  wasLogged,
  type LogFields,
} from '../../observability/log.js';
import { createConcurrencyLimit } from '../../shared/helpers/concurrency-limit.js';
import { todayTimelessDate, withTimeout } from '../../shared/helpers/index.js';
import { AdminContextProvider } from '../admin-context/providers/admin-context.provider.js';
import { ProviderCredentialsProvider } from '../provider-credentials/providers/provider-credentials.provider.js';
import { GREEN_INVOICE_READ_CONCURRENCY, retryOnRateLimit } from './green-invoice-rate-limit.js';
import { GreenInvoiceTokenCacheProvider } from './green-invoice-token-cache.js';

const { log } = getLogger(import.meta.url);

/** How long Green Invoice has to list its documents, while a person waits for it. */
const LIST_TIMEOUT_MS = 20_000;
/** The most documents that it lists at a time. */
const PAGE_SIZE = 100;

export type ExpenseDraft = NonNullable<
  Extract<
    Awaited<ReturnType<Sdk['searchExpenseDrafts_query']>>['searchExpenseDrafts'],
    { items: Array<unknown> }
  >['items'][number]
>;
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class GreenInvoiceClientProvider {
  private initPromise: Promise<Sdk> | null = null;
  /**
   * Shared by the by-id loaders, so a page that resolves one Green Invoice object per row sends a few
   * requests at a time instead of the whole page at once (which Green Invoice answers with 429).
   */
  private readLimit = createConcurrencyLimit(GREEN_INVOICE_READ_CONCURRENCY);

  constructor(
    private adminContextProvider: AdminContextProvider,
    private credentialsProvider: ProviderCredentialsProvider,
    private tokenCache: GreenInvoiceTokenCacheProvider,
    // Optional: absent when the provider is built directly (tests, scripts).
    @Optional() @Inject(CONTEXT) private requestContext?: GraphQLModules.GlobalContext,
  ) {}

  /** Logs a failed call with the operation and request it belongs to; see {@link failure}. */
  private fail(
    message: string,
    greenInvoiceCall: string,
    error: unknown,
    fields?: LogFields,
  ): Error {
    const requestLog = this.requestContext?.requestLog;
    return failure(message, greenInvoiceCall, error, {
      ...fields,
      operationName: requestLog?.operationName ?? null,
      requestId: requestLog?.requestId ?? null,
    });
  }

  private init(): Promise<Sdk> {
    // The failure is wrapped, and so logged, once inside the cached promise: concurrent callers then
    // share one marked error instead of each logging the same failed initialization.
    this.initPromise ??= this._doInit().catch((e: unknown) => {
      throw this.fail('Green Invoice SDK error', 'init', e);
    });
    return this.initPromise;
  }

  private async _doInit(): Promise<Sdk> {
    // Read before the credentials: if they are removed or replaced (which evicts the key) after this
    // point, the SDK sees a newer epoch and stops using the shared cache, so the old key can't put
    // its token back. Credential writes commit before evicting, so a later read sees the new state.
    const epoch = this.tokenCache.epoch;
    const fromDb = await this.credentialsProvider.getGreenInvoiceCredentials();
    const creds = fromDb ?? null;

    if (!creds) {
      throw new GraphQLError('Green Invoice credentials not configured for this tenant', {
        extensions: { code: 'PROVIDER_NOT_CONFIGURED' },
      });
    }

    // the access token comes from the app-wide cache on each call, so it is reused across operations
    return createGreenInvoiceSdk({
      id: creds.id,
      secret: creds.secret,
      tokenCache: this.tokenCache,
      epoch,
    });
  }

  public getSDK(): Promise<Sdk> {
    return this.init();
  }

  /**
   * Expenses
   * */

  public async addExpenseDraftByFile(file: File | Blob): Promise<ExpenseDraft> {
    try {
      const { defaultLocalCurrency } = await this.adminContextProvider.getVerifiedAdminContext();
      // convert what-wg file to nodejs file
      const newFile = new File(
        [Buffer.from(await file.arrayBuffer())],
        'name' in file ? file.name : 'new-file',
        {
          type: file.type,
        },
      );

      // get file upload url + params
      const sdk = await this.getSDK();
      const { getFileUploadUrl: fileUploadParams } = await sdk.getFileUploadUrl_query({
        context: 'expense',
        data: { source: 5 },
      });

      if (!fileUploadParams) {
        throw new Error('No file upload params returned');
      }

      const form = new FormData();
      for (const [field, value] of Object.entries(fileUploadParams.fields)) {
        if (value) {
          // replace field names underscores with dashes (originally dashes, Mesh converted to underscores to match GraphQL spec)
          form.append(field.replaceAll('_', '-'), value as string);
        }
      }
      form.append('file', newFile, newFile.name);

      const uploadTime = new Date().getTime();

      // upload the file
      await fetch(fileUploadParams.url, {
        method: 'POST',
        body: form,
      }).then(async res => {
        if (![200, 201, 204].includes(res.status)) {
          throw new Error('Failed to upload file');
        }
        return;
      });

      // TODO: next section is temporary fix until decent webhook will be set up
      let retryCounter = 15; // 30 seconds
      while (retryCounter > 0) {
        await new Promise(resolve => setTimeout(resolve, 2000)); // 2 second delay to allow Green Invoice to process the file.

        const res = await sdk.searchExpenseDrafts_query({
          input: {
            fromDate: todayTimelessDate(),
            toDate: todayTimelessDate(),
          },
        });
        if (
          res.searchExpenseDrafts &&
          'items' in res.searchExpenseDrafts &&
          res.searchExpenseDrafts.items.length
        ) {
          const items = res.searchExpenseDrafts.items.filter(item => {
            return !!item && item?.creationDate > uploadTime / 1000;
          }) as ExpenseDraft[];
          if (items.length > 1) {
            // currently we cannot differentiate between drafts
            throw new Error('Multiple drafts found');
          }
          if (items.length === 1) {
            const { expense } = items[0];
            // check if any actual OCR fields exists
            if (
              expense.amount !== null ||
              expense.currency !== defaultLocalCurrency ||
              expense.date !== null ||
              expense.documentType !== '_20' ||
              expense.number !== null ||
              expense.vat !== 0
            ) {
              log('info', 'green-invoice-expense-draft-ready', {
                waitedSeconds: (15 - retryCounter) * 2,
              });
              return items[0];
            }
          }
        }

        retryCounter -= 1;
      }

      log('warn', 'green-invoice-expense-draft-timeout', { detail: 'returning an empty draft' });
      const emptyDraft = {
        expense: {
          documentType: '_405', // "receipt on donation" which is not supported, resulting in unprocessed document
          number: null,
          date: null,
          amount: 0,
          currency: defaultLocalCurrency,
          vat: 0,
        },
      } as ExpenseDraft;
      return emptyDraft;
    } catch (e) {
      throw this.fail('Green Invoice Add Expense Draft error', 'addExpenseDraftByFile', e);
    }
  }

  /**
   * Documents
   * */

  public async searchDocuments(...params: Parameters<Sdk['searchDocuments_query']>) {
    const sdk = await this.getSDK();
    return sdk.searchDocuments_query(...params).then(res => {
      for (const doc of res.searchDocuments?.items ?? []) {
        if (doc) this.documentLoader.prime(doc.id, doc);
      }

      return res.searchDocuments;
    });
  }

  /**
   * A page of its documents, the one created last first. Throws when they do not come like that: a
   * document that is overlooked here could be issued again.
   */
  public async listNewestDocuments(
    page = 1,
  ): Promise<{ documents: _DOLLAR_defs_Document[]; isLastPage: boolean }> {
    const result = await withTimeout(
      retryOnRateLimit(() =>
        this.searchDocuments({ input: { pageSize: PAGE_SIZE, sort: 'creationDate', page } }),
      ),
      LIST_TIMEOUT_MS,
    );
    // An error can also come as the answer itself, which has no items
    if (!result?.items) {
      throw new Error('Green Invoice did not list its documents');
    }
    const documents = result.items.filter(document => document !== null);
    if (documents.length > 0 && documents[0]!.creationDate < documents.at(-1)!.creationDate) {
      throw new Error('Green Invoice did not list its documents newest first');
    }
    return { documents, isLastPage: result.items.length < PAGE_SIZE };
  }

  private newestDocuments: Promise<_DOLLAR_defs_Document[]> | null = null;

  /** The first page of them, as it was when this operation first asked. */
  public getNewestDocuments(): Promise<_DOLLAR_defs_Document[]> {
    this.newestDocuments ??= this.listNewestDocuments().then(({ documents }) => documents);
    return this.newestDocuments;
  }

  /** Issues the document, every time it is called: see `issueOnce`, its only caller. */
  public async addDocuments(...params: Parameters<Sdk['addDocument_mutation']>) {
    const sdk = await this.getSDK();
    return sdk.addDocument_mutation(...params).then(res => res.addDocument);
  }

  public async previewDocuments(...params: Parameters<Sdk['previewDocument_query']>) {
    const sdk = await this.getSDK();
    return sdk.previewDocument_query(...params).then(res => res.previewDocument);
  }

  public async getLinkedDocuments(documentId: string) {
    const sdk = await this.getSDK();
    return retryOnRateLimit(() => sdk.getLinkedDocuments_query({ id: documentId })).then(
      res => res.getLinkedDocuments,
    );
  }

  public async getDocumentLinks(documentId: string) {
    const sdk = await this.getSDK();
    return retryOnRateLimit(() => sdk.getDocumentsDownloadLinks_query({ id: documentId })).then(
      res => res.getDocumentsDownloadLinks,
    );
  }

  /**
   * Fetches each id on its own, a few at a time, retrying when Green Invoice rate-limits the call. A
   * failed id resolves to its own error, so one failure no longer fails every other id of the batch
   * (a whole page of rows, when a list resolves one object per row).
   */
  private async _batchLoadByIds<T extends { id?: string | null }>(
    ids: readonly string[],
    fetcher: (sdk: Sdk, id: string) => Promise<T | null | undefined>,
    primingFunction: (item: T) => void,
  ): Promise<(T | null | Error)[]> {
    const sdk = await this.getSDK();
    const uniqueIds = Array.from(new Set(ids));
    const results = new Map<string, T | null | Error>();
    await Promise.all(
      uniqueIds.map(async id => {
        try {
          const item = await this.readLimit(() => retryOnRateLimit(() => fetcher(sdk, id)));
          if (item?.id) {
            primingFunction(item);
          }
          results.set(id, item ?? null);
        } catch (error) {
          results.set(id, error instanceof Error ? error : new Error(String(error)));
        }
      }),
    );

    return ids.map(id => results.get(id) ?? null);
  }

  private async batchDocumentsByIds(ids: readonly string[]) {
    return this._batchLoadByIds(
      ids,
      (sdk, id) => sdk.getDocument_query({ id }).then(res => res.getDocument),
      item => this.documentLoader.prime(item.id!, item),
    );
  }

  public documentLoader = new DataLoader((ids: readonly string[]) => this.batchDocumentsByIds(ids));

  public async closeDocument(documentId: string) {
    this.invalidateDocument(documentId);
    const sdk = await this.getSDK();
    return retryOnRateLimit(() => sdk.closeDocument_mutation({ id: documentId })).then(
      res => res.closeDocument,
    );
  }

  public invalidateDocument(documentId: string) {
    this.documentLoader.clear(documentId);
  }

  /**
   * Clients
   * */

  private async batchClientsByIds(ids: readonly string[]) {
    return this._batchLoadByIds(
      ids,
      (sdk, id) => sdk.getClient_query({ id }).then(res => res.getClient),
      item => this.clientLoader.prime(item.id!, item),
    );
  }

  public clientLoader = new DataLoader((ids: readonly string[]) => this.batchClientsByIds(ids));

  public async createClient(
    input: _DOLLAR_defs_addClientRequest_Input,
  ): Promise<_DOLLAR_defs_getClientResponse> {
    try {
      const sdk = await this.getSDK();
      const client = await sdk.addClient_mutation({ input }).then(res => res.addClient);
      if (!client) {
        throw new Error('Failed to create Green Invoice client');
      }
      if ('errorMessage' in client) {
        throw new GreenInvoiceErrorResponse('create Green Invoice client', client);
      }

      const { id } = client as _DOLLAR_defs_getClientResponse;
      if (id) {
        this.clientLoader.prime(id, client);
      }
      return client as _DOLLAR_defs_getClientResponse;
    } catch (error) {
      throw this.fail('Green Invoice Create Client error', 'createClient', error);
    }
  }

  public async updateClient(
    args: updateClient_mutationMutationVariables,
  ): Promise<_DOLLAR_defs_getClientResponse> {
    try {
      const sdk = await this.getSDK();
      const client = await sdk.updateClient_mutation(args).then(res => res.updateClient);
      if (!client) {
        throw new Error('Failed to update Green Invoice client');
      }
      if ('errorMessage' in client) {
        throw new GreenInvoiceErrorResponse('update Green Invoice client', client);
      }

      const { id } = client as _DOLLAR_defs_getClientResponse;
      if (id) {
        this.clientLoader.prime(id, client);
      }
      return client as _DOLLAR_defs_getClientResponse;
    } catch (error) {
      this.invalidateClient(args.id);
      throw this.fail('Green Invoice Update Client error', 'updateClient', error, {
        greenInvoiceClientId: args.id,
      });
    }
  }

  public async deleteClient(clientId: string): Promise<_DOLLAR_defs_getClientResponse> {
    try {
      const sdk = await this.getSDK();
      const client = await sdk
        .deleteClient_mutation({ id: clientId })
        .then(res => res.deleteClient);
      if (!client) {
        throw new Error('Failed to delete Green Invoice client');
      }
      if ('errorMessage' in client) {
        throw new GreenInvoiceErrorResponse('delete Green Invoice client', client);
      }

      this.invalidateClient(clientId);
      return client as _DOLLAR_defs_getClientResponse;
    } catch (error) {
      this.invalidateClient(clientId);
      throw this.fail('Green Invoice Delete Client error', 'deleteClient', error, {
        greenInvoiceClientId: clientId,
      });
    }
  }

  public invalidateClient(clientId: string) {
    this.clientLoader.clear(clientId);
  }
}

/** What Green Invoice said about a failed call. Never the response body, which can echo client data. */
export type UpstreamErrorDetails = {
  /** HTTP status of the upstream response. */
  status: number | null;
  /** Green Invoice's own `errorCode`. */
  upstreamCode: number | string | null;
  /**
   * Green Invoice's own `errorMessage`, which says why it rejected the call. Cleaned: it can echo the
   * client's data, so digit runs (tax ids, phone numbers), emails and credentials are masked, and it
   * is capped at 200 characters. Both the log line and the message thrown to the user carry it.
   */
  upstreamMessage: string | null;
};

const MAX_UPSTREAM_MESSAGE_LENGTH = 200;

/** See {@link UpstreamErrorDetails.upstreamMessage}. */
export function cleanUpstreamMessage(message: string): string {
  const cleaned = scrubText(message).replaceAll(/\d{5,}/g, '[number]');
  return cleaned.length > MAX_UPSTREAM_MESSAGE_LENGTH
    ? `${cleaned.slice(0, MAX_UPSTREAM_MESSAGE_LENGTH)}…`
    : cleaned;
}

/**
 * Green Invoice answered with an `ErrorResponse` instead of the result. Its message stays out of
 * `message`: it is carried, cleaned, as {@link UpstreamErrorDetails} (see `upstreamErrorDetails`).
 */
export class GreenInvoiceErrorResponse extends Error {
  readonly upstreamCode: number | string | null;
  readonly upstreamMessage: string | null;

  constructor(action: string, response: { errorCode?: unknown; errorMessage?: unknown }) {
    super(`Failed to ${action}`);
    this.name = 'GreenInvoiceErrorResponse';
    this.upstreamCode =
      typeof response.errorCode === 'number' || typeof response.errorCode === 'string'
        ? response.errorCode
        : null;
    this.upstreamMessage =
      typeof response.errorMessage === 'string'
        ? cleanUpstreamMessage(response.errorMessage)
        : null;
  }
}

/**
 * Finds the upstream response behind an SDK error: the REST transport puts it on the GraphQL error's
 * `extensions.response`, and the SDK throws several errors as an `AggregateError`. Follows `cause`, so
 * it also works on an error this provider already wrapped.
 */
export function upstreamErrorDetails(error: unknown, depth = 0): UpstreamErrorDetails | null {
  if (typeof error !== 'object' || error === null || depth > 4) {
    return null;
  }
  if (error instanceof GreenInvoiceErrorResponse) {
    return {
      status: null,
      upstreamCode: error.upstreamCode,
      upstreamMessage: error.upstreamMessage,
    };
  }
  if (error instanceof AggregateError) {
    for (const inner of error.errors) {
      const found = upstreamErrorDetails(inner, depth + 1);
      if (found) {
        return found;
      }
    }
  }
  const response = (error as { extensions?: { response?: { status?: unknown; body?: unknown } } })
    .extensions?.response;
  if (response) {
    const body =
      typeof response.body === 'object' && response.body !== null
        ? (response.body as { errorCode?: unknown; errorMessage?: unknown })
        : {};
    return {
      status: typeof response.status === 'number' ? response.status : null,
      upstreamCode:
        typeof body.errorCode === 'number' || typeof body.errorCode === 'string'
          ? body.errorCode
          : null,
      upstreamMessage:
        typeof body.errorMessage === 'string' ? cleanUpstreamMessage(body.errorMessage) : null,
    };
  }
  return upstreamErrorDetails((error as { cause?: unknown }).cause, depth + 1);
}

/**
 * Logs a failed Green Invoice call with the upstream reason, and returns the error to throw.
 *
 * Logged here, not only at the GraphQL boundary: callers such as `updateClient` turn the error into a
 * `CommonError`, so it may never reach it, and only this site has the upstream response. The thrown
 * message carries the reason too, so a `CommonError` built from it tells the user why. An error that
 * already went through here (`getSDK` failing inside `updateClient`) is rethrown as is, so one
 * failure is one line.
 */
function failure(
  message: string,
  greenInvoiceCall: string,
  error: unknown,
  fields?: LogFields,
): Error {
  if (error instanceof Error && wasLogged(error)) {
    return error;
  }
  const upstream = upstreamErrorDetails(error);
  // Cleaned like Green Invoice's own message: an error here can embed upstream text.
  const errorMessage = cleanUpstreamMessage(error instanceof Error ? error.message : String(error));
  // A page left while it loaded is no failed call: see `RequestAbandonedError`.
  if (!isRequestAbandoned(error)) {
    log('error', 'green-invoice-call-failed', {
      // Not `operation`: easy to mistake for the GraphQL `operationName` this line also carries.
      greenInvoiceCall,
      ...fields,
      ...upstream,
      message: errorMessage,
      causes: causeChain(error),
    });
  }
  const reason = upstream?.upstreamMessage ?? (error instanceof Error ? errorMessage : undefined);
  const wrapped = new Error(reason ? `${message}: ${reason}` : message, { cause: error });
  markLogged(wrapped);
  return wrapped;
}

/**
 * The name and code of each error under `error` (`fetch failed` → `ECONNREFUSED`), so this line keeps
 * the underlying reason once the request log stops repeating it. Messages are left out: the access
 * token error embeds the token endpoint's response body in its message.
 */
function causeChain(error: unknown): Array<{ name: string; code: string | number | null }> {
  const chain: Array<{ name: string; code: string | number | null }> = [];
  let current = error instanceof Error ? error.cause : undefined;
  for (let depth = 0; current !== undefined && current !== null && depth < 4; depth += 1) {
    const code = (current as { code?: unknown }).code;
    chain.push({
      name: current instanceof Error ? current.name : typeof current,
      code: typeof code === 'string' || typeof code === 'number' ? code : null,
    });
    current = current instanceof Error ? current.cause : undefined;
  }
  return chain;
}
