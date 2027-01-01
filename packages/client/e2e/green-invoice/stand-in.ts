import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { GREEN_INVOICE_PORT, GREEN_INVOICE_URL } from '../env.js';

/** What the server sends to have a document issued, as far as the stand-in looks at it. */
type Asked = {
  /** Emails the document to each of `emails`. */
  client: { id: string; emails?: string[] };
  type: number;
  date: string;
  currency: string;
  description?: string;
  remarks?: string;
  income?: { price: number; quantity: number; description?: string }[];
};

/** A document Green Invoice has. */
export type GreenInvoiceDocument = Asked & {
  id: string;
  number: string;
  createdAt: number;
  isClosed: boolean;
};

/** An empty PDF, as Green Invoice sends a preview. */
const PDF = Buffer.from('%PDF-1.4\n').toString('base64');

/**
 * Stands in for Green Invoice: it holds the documents it was asked to issue, which is all that
 * clients of it ever get. Tests count them here, and not by what the app says it did.
 */
export class GreenInvoice {
  /** Every document it has, the oldest first. */
  readonly documents: GreenInvoiceDocument[] = [];
  /** Cuts every connection without an answer. */
  isDown = false;
  /** Runs once a document is issued, before the answer goes out. */
  onIssued: (() => void | Promise<void>) | null = null;
  readonly #server = createServer((request, response) => {
    void this.#handle(request, response);
  });

  async start(): Promise<void> {
    this.#server.listen(GREEN_INVOICE_PORT);
    await once(this.#server, 'listening');
  }

  async stop(): Promise<void> {
    this.#server.close();
    this.#server.closeAllConnections();
    await once(this.#server, 'close');
  }

  /** What was issued to a client, whoever asked for it. */
  issuedTo(clientId: string): GreenInvoiceDocument[] {
    return this.documents.filter(({ client }) => client.id === clientId);
  }

  /** Adds a document, as a person does on the site of Green Invoice. */
  issue(asked: Asked): GreenInvoiceDocument {
    const document = {
      ...asked,
      id: randomUUID(),
      number: String(70_001 + this.documents.length),
      createdAt: Math.floor(Date.now() / 1000),
      isClosed: false,
    };
    this.documents.push(document);
    return document;
  }

  async #handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await readBody(request);
    const answer = this.isDown ? undefined : await this.#answer(request, body);
    // It can go down while it works on the answer
    if (this.isDown) {
      request.socket.destroy();
      return;
    }
    response.writeHead(answer ? 200 : 404, { 'content-type': 'application/json' });
    response.end(JSON.stringify(answer ?? { errorCode: 404, errorMessage: 'Not found' }));
  }

  async #answer({ method, url = '' }: IncomingMessage, body: unknown): Promise<unknown> {
    const [kind, id, action] = url.replace(/^\/(api\/v1\/)?/, '').split('/');
    if (kind === 'files') {
      // The server reads the file it was given the address of, whatever is in it
      return { id };
    }
    if (kind === 'clients') {
      return { id, name: 'Client in Green Invoice', emails: [`${id}@client.test`], active: true };
    }
    if (kind !== 'documents') {
      return undefined;
    }
    if (method === 'POST' && !id) {
      const document = this.issue(body as Asked);
      await this.onIssued?.();
      return { ...linksOf(document), id: document.id, number: document.number };
    }
    if (id === 'preview') {
      return { file: PDF };
    }
    if (id === 'search') {
      const items = this.documents.map(detailsOf).reverse();
      return { total: items.length, page: 1, pageSize: 100, pages: 1, items };
    }
    const document = this.documents.find(candidate => candidate.id === id);
    if (!document) {
      return undefined;
    }
    if (action === 'close') {
      document.isClosed = true;
      return {};
    }
    return action === 'download' ? linksOf(document).url : detailsOf(document);
  }
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const text = (await request.toArray()).map(String).join('');
  return text ? JSON.parse(text) : undefined;
}

const linksOf = ({ id }: GreenInvoiceDocument) => {
  const address = `${GREEN_INVOICE_URL}/files/${id}.pdf`;
  return { lang: 'en', signed: true, url: { he: address, en: address, origin: address } };
};

/** All that Green Invoice tells about a document. Most of it is nothing the app reads. */
function detailsOf(document: GreenInvoiceDocument): object {
  const { id, number, createdAt, client, type, date, currency, income = [] } = document;
  const amount = income.reduce((sum, { price, quantity }) => sum + price * quantity, 0);
  return {
    ...linksOf(document),
    id,
    number,
    type,
    currency,
    amount,
    client: { id: client.id, name: 'Client in Green Invoice' },
    creationDate: createdAt,
    documentDate: date,
    description: document.description ?? '',
    remarks: document.remarks ?? '',
    income: income.map(line => ({
      ...line,
      currency,
      vatType: 0,
      description: line.description ?? '',
    })),
    payment: [],
    status: document.isClosed ? 1 : 0,
    vat: 0,
    vatRate: 0,
    vatType: 0,
    amountDueVat: amount,
    amountDueVatLocal: amount,
    amountExcludeVat: amount,
    amountExemptVat: 0,
    amountLocal: amount,
    amountOpened: amount,
    calculatedAmountLocal: amount,
    calculatedAmountOpenedLocal: amount,
    calculatedIncomeAmountExcludeLocal: amount,
    calculatedIncomeAmountLocal: amount,
    calculatedPaymentAmountLocal: 0,
    currencyRate: 1,
    cancellable: false,
    downloaded: false,
    reverseCharge: false,
    rounding: false,
    taxConfirmationEligible: false,
    data: { tags: [] },
    ref: [],
    skinId: 1,
    templateId: 1,
    business: {
      accountantDocsEmailSettings: 0,
      accountantEmails: [],
      accountantReportEmailSettings: 0,
      accountingType: 0,
      active: true,
      advanceNationalInsuranceRate: 0,
      advanceTaxRate: 0,
      bankDisplay: false,
      bankDisplayEn: false,
      deductionRate: 0,
      documentsEmailSettings: 0,
      emailSubjectType: 0,
      exemption: false,
      incomeReportEmailSettings: 0,
      incomeReportFormatType: 0,
      reportSendingDay: 0,
      senderEmailSettings: 0,
      type: 1,
    },
  };
}
