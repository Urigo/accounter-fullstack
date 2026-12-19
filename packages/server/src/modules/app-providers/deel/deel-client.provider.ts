import { GraphQLError } from 'graphql';
import { Inject, Injectable, Scope } from 'graphql-modules';
import { Currency } from '../../../shared/enums.js';
import { addYearsToTimelessDate, todayTimelessDate } from '../../../shared/helpers/index.js';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment, TimelessDateString } from '../../../shared/types/index.js';
import { ProviderCredentialsProvider } from '../../provider-credentials/providers/provider-credentials.provider.js';
import {
  ContractSchema,
  downloadInvoicePdfSchema,
  Invoice,
  PaymentReceipts,
  retrieveInvoicesSchema,
  retrievePaymentBreakdownSchema,
  retrievePaymentReceiptsSchema,
} from './schemas.js';

/**
 * Most pages one list request follows. A year of Deel data is far below it: it only stops a paging
 * bug from looping forever, and it throws rather than return a truncated list.
 */
export const MAX_PAGES = 1000;

/** Invoices requested per page of `GET /invoices` */
export const INVOICES_PAGE_SIZE = 50;

/** Per-request timeout, covering both waiting for headers and reading the body */
export const DEEL_REQUEST_TIMEOUT_MS = 30_000;

/** Total attempts for a transient failure (network, timeout, 429 or 5xx) */
export const DEEL_MAX_ATTEMPTS = 3;

/** First retry delay; doubles each attempt when Deel sends no Retry-After */
export const DEEL_RETRY_BASE_DELAY_MS = 500;

const DEEL_MAX_RETRY_DELAY_MS = 30_000;

class RetryableDeelRequestError extends Error {
  constructor(
    message: string,
    readonly retryAfterMs?: number,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

function parseRetryAfterMs(value: string | null): number | undefined {
  if (!value) {
    return undefined;
  }
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000;
  }
  const date = Date.parse(value);
  if (Number.isFinite(date)) {
    return Math.max(0, date - Date.now());
  }
  return undefined;
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, milliseconds);
  });
}

/**
 * The API version each endpoint is called with, sent as `X-Version`
 * (https://developer.deel.com/api/api-versioning). Deel versions endpoints one by one and answers
 * 400 to a version an endpoint does not publish, so each is pinned to the newest stable version its
 * reference lists (https://developer.deel.com/api/stable/reference/endpoints/accounting/llms.txt),
 * the one its schema in `schemas.ts` follows. Without the header Deel serves the oldest version
 * that is not sunset, whose response can differ from the one the schema expects.
 *
 * `GET /contracts/{contract_id}` is not listed: its reference page carries no version and documents
 * no `X-Version` header, and it is only read to describe a contract missing from the DB.
 */
export const DEEL_API_VERSIONS = {
  paymentReceipts: '2026-07-06',
  paymentBreakdown: '2026-01-01',
  invoices: '2026-01-01',
  invoiceDownload: '2026-01-01',
} as const;

type DeelApiVersion = (typeof DEEL_API_VERSIONS)[keyof typeof DEEL_API_VERSIONS];

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class DeelClientProvider {
  private host = 'https://api.letsdeel.com/rest/v2';
  private tokenPromise: Promise<string> | null = null;

  constructor(
    @Inject(ENVIRONMENT) private env: Environment,
    private credentialsProvider: ProviderCredentialsProvider,
  ) {}

  private getApiToken(): Promise<string> {
    this.tokenPromise ??= this._fetchToken();
    return this.tokenPromise;
  }

  private async _fetchToken(): Promise<string> {
    const fromDb = await this.credentialsProvider.getDeelCredentials();
    const token = fromDb?.apiToken ?? null;

    if (!token) {
      throw new GraphQLError('Deel credentials not configured for this tenant', {
        extensions: { code: 'PROVIDER_NOT_CONFIGURED' },
      });
    }

    return token;
  }

  private async requestHeaders(version?: DeelApiVersion): Promise<Record<string, string>> {
    return {
      accept: 'application/json',
      authorization: `Bearer ${await this.getApiToken()}`,
      ...(version ? { 'x-version': version } : {}),
    };
  }

  private async fetchWithRetry<T>(
    endpoint: string,
    url: URL,
    headers: Record<string, string> | undefined,
    read: (response: Response) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.fetchOnce(endpoint, url, headers, read);
      } catch (error) {
        if (!(error instanceof RetryableDeelRequestError) || attempt >= DEEL_MAX_ATTEMPTS) {
          throw error;
        }
        const backoff = DEEL_RETRY_BASE_DELAY_MS * 2 ** (attempt - 1);
        const delay = Math.min(error.retryAfterMs ?? backoff, DEEL_MAX_RETRY_DELAY_MS);
        await sleep(delay);
      }
    }
  }

  private async fetchOnce<T>(
    endpoint: string,
    url: URL,
    headers: Record<string, string> | undefined,
    read: (response: Response) => Promise<T>,
  ): Promise<T> {
    const controller = new AbortController();
    const timeoutError = () =>
      new RetryableDeelRequestError(
        `Deel API ${endpoint} timed out after ${DEEL_REQUEST_TIMEOUT_MS}ms`,
      );
    const timer = setTimeout(() => controller.abort(), DEEL_REQUEST_TIMEOUT_MS);

    try {
      let response: Response;
      try {
        response = await fetch(url, {
          ...(headers ? { headers } : {}),
          signal: controller.signal,
        });
      } catch (error) {
        if (controller.signal.aborted) {
          throw timeoutError();
        }
        throw new RetryableDeelRequestError(
          `Deel API ${endpoint} request failed: ${error instanceof Error ? error.message : String(error)}`,
          undefined,
          { cause: error },
        );
      }

      if (!response.ok) {
        const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
        void response.body?.cancel().catch(() => {});
        const message = `Deel API ${endpoint} returned HTTP ${response.status}`;
        if (response.status === 429 || response.status >= 500) {
          throw new RetryableDeelRequestError(message, retryAfterMs);
        }
        throw new Error(message);
      }

      try {
        return await read(response);
      } catch (error) {
        if (controller.signal.aborted) {
          throw timeoutError();
        }
        throw new Error(`Deel API ${endpoint} returned an unreadable response`, {
          cause: error,
        });
      }
    } finally {
      clearTimeout(timer);
    }
  }

  private fetchJson(
    endpoint: string,
    url: URL,
    headers: Record<string, string>,
  ): Promise<Record<string, unknown>> {
    return this.fetchWithRetry(
      endpoint,
      url,
      headers,
      async response => (await response.json()) as Record<string, unknown>,
    );
  }

  private fetchBinary(endpoint: string, url: URL): Promise<ArrayBuffer> {
    return this.fetchWithRetry(endpoint, url, undefined, response => response.arrayBuffer());
  }

  /**
   * All paid payment receipts of the last year. Follows Deel's cursor until it reports no more
   * pages.
   */
  public async getPaymentReceipts(): Promise<PaymentReceipts[]> {
    try {
      const headers = await this.requestHeaders(DEEL_API_VERSIONS.paymentReceipts);
      const queryVars: {
        date_from: TimelessDateString;
        date_to: TimelessDateString;
        currencies?: Currency;
        entities?: 'company' | 'individual';
        statuses?: 'paid' | 'processing';
      } = {
        date_from: addYearsToTimelessDate(todayTimelessDate(), -1),
        date_to: todayTimelessDate(),
        // only completed payments are synced; `fetchReceipts` filters again in case Deel ignores this
        statuses: 'paid',
      };
      const receipts: PaymentReceipts[] = [];
      const seenCursors = new Set<string>();
      let cursor: string | null = null;

      for (let page = 1; page <= MAX_PAGES; page++) {
        const url = new URL(`${this.host}/payments`);
        for (const [key, value] of Object.entries(queryVars)) {
          url.searchParams.set(key, value);
        }
        if (cursor) {
          url.searchParams.set('cursor', cursor);
        }
        const rawData = await this.fetchJson('GET /payments', url, headers);

        if ('errors' in rawData) {
          throw new Error('Deel API GET /payments returned an error');
        }

        const { data } = retrievePaymentReceiptsSchema.parse(rawData, { reportInput: true });
        receipts.push(...data.rows);

        if (data.has_more === false) {
          return receipts;
        }
        if (!data.next_cursor) {
          if (data.has_more) {
            throw new Error('Deel reported more payment receipts but sent no cursor to fetch them');
          }
          return receipts;
        }
        if (seenCursors.has(data.next_cursor)) {
          throw new Error(`Deel returned the payment receipts cursor ${data.next_cursor} twice`);
        }
        seenCursors.add(data.next_cursor);
        cursor = data.next_cursor;
      }

      throw new Error(`Deel payment receipts did not end within ${MAX_PAGES} pages`);
    } catch (error) {
      const message = 'Failed to fetch Deel payment receipts';
      console.error(`${message}: ${error}`);
      throw new Error(message, { cause: error });
    }
  }

  public async getPaymentBreakdown(paymentId: string) {
    try {
      const url = new URL(`${this.host}/payments/${paymentId}/breakdown`);
      const endpoint = `GET /payments/${paymentId}/breakdown`;
      const rawData = await this.fetchJson(
        endpoint,
        url,
        await this.requestHeaders(DEEL_API_VERSIONS.paymentBreakdown),
      );

      if ('errors' in rawData) {
        throw new Error(`Deel API ${endpoint} returned an error`);
      }

      const data = retrievePaymentBreakdownSchema.parse(rawData, { reportInput: true });

      return data;
    } catch (error) {
      const message = 'Failed to fetch Deel payment breakdown';
      console.error(`${message}: ${error}`);
      throw new Error(message, { cause: error });
    }
  }

  /**
   * All invoices issued since `issuedFrom`, by default in the last year. Pages by offset until
   * Deel's `total_rows` is reached or a page comes back empty.
   */
  public async getSalaryInvoices(issuedFrom?: TimelessDateString) {
    const invoices: Invoice[] = [];
    try {
      const headers = await this.requestHeaders(DEEL_API_VERSIONS.invoices);
      const queryVars: {
        issued_from_date?: TimelessDateString;
        issued_to_date?: TimelessDateString;
        entities?: 'company' | 'individual';
        limit?: number;
      } = {
        limit: INVOICES_PAGE_SIZE,
        issued_from_date: issuedFrom ?? addYearsToTimelessDate(todayTimelessDate(), -1),
      };
      let offset = 0;

      for (let page = 1; page <= MAX_PAGES; page++) {
        const url = new URL(`${this.host}/invoices`);
        for (const [key, value] of Object.entries({ ...queryVars, offset })) {
          url.searchParams.set(key, String(value));
        }
        const rawData = await this.fetchJson('GET /invoices', url, headers);

        if ('errors' in rawData) {
          throw new Error('Deel API GET /invoices returned an error');
        }

        const { data: rows, page: pageInfo } = retrieveInvoicesSchema.parse(rawData, {
          reportInput: true,
        });

        if (rows.length === 0) {
          return invoices;
        }
        invoices.push(
          // `issued_at` and `due_date` stay the ISO instants Deel sends: the day a document is
          // dated on is taken from them in the tenant's timezone (see `prepareDeelInvoiceDocument`)
          ...rows.map(invoice => ({
            ...invoice,
            // NOTE: contract ID -261 refers to "independent contractor", so we normalize it to null
            contract_id: invoice.contract_id === '-261' ? null : invoice.contract_id,
          })),
        );

        // advance by what was received, in case Deel caps the page below the requested limit
        offset += rows.length;
        if (offset >= pageInfo.total_rows) {
          return invoices;
        }
      }

      throw new Error(`Deel invoices did not end within ${MAX_PAGES} pages`);
    } catch (error) {
      const message = 'Failed to fetch Deel salary invoices';
      console.error(`${message}: ${error}`);
      throw new Error(message, { cause: error });
    }
  }

  public async getSalaryInvoiceFile(id: string) {
    try {
      const url = new URL(`${this.host}/invoices/${id}/download`);
      const rawData = await this.fetchJson(
        `GET /invoices/${id}/download`,
        url,
        await this.requestHeaders(DEEL_API_VERSIONS.invoiceDownload),
      );

      const data = downloadInvoicePdfSchema.parse(rawData, { reportInput: true });

      if (!data.data.url) {
        throw new Error('Deel invoice file download URL is missing');
      }

      const invoiceFileBuffer = await this.fetchBinary('GET invoice file', new URL(data.data.url));
      const blob = new Blob([invoiceFileBuffer], { type: 'application/pdf' });

      return blob;
    } catch (error) {
      const message = 'Failed to fetch Deel invoice file';
      console.error(`${message}: ${error}`);
      throw new Error(message, { cause: error });
    }
  }

  public async getContractDetails(contractId: string) {
    try {
      const url = new URL(`${this.host}/contracts/${contractId}`);
      // unversioned: see `DEEL_API_VERSIONS`
      const endpoint = `GET /contracts/${contractId}`;
      const rawData = await this.fetchJson(endpoint, url, await this.requestHeaders());

      if ('errors' in rawData) {
        throw new Error(`Deel API ${endpoint} returned an error`);
      }

      const contract = ContractSchema.safeParse(rawData);
      if (!contract.success) {
        let errorMessage = 'Deel contract data validation failed';
        for (const issue of contract.error.issues) {
          errorMessage += `\n - Path: ${issue.path.join('.')}, Message: ${issue.message}`;
        }
        throw new Error(errorMessage);
      }
      return contract.data;
    } catch (error) {
      const message = 'Failed to fetch Deel contract details';
      console.error(`${message}: ${error}`);
      throw new Error(message, { cause: error });
    }
  }
}
