import { generateKeyPairSync } from 'node:crypto';
import { STILL_OWED } from '../../modules/netsuite/helpers/suiteql.helper.js';

/**
 * A NetSuite account that lives in memory. It answers the requests Accounter sends to SuiteTalk
 * REST the way the real one does, and keeps what is written to it, so a suite can send expenses,
 * pay them "in NetSuite" and see them come back.
 *
 * It knows the queries of `modules/netsuite` by the tables they read, not SuiteQL itself: a query it
 * does not know fails the test that sent it. Values come back as strings and a null column is left
 * out, as SuiteQL does. All names, numbers and ids are made up.
 */

export type FakeLine = {
  line: number;
  account: string;
  /** positive for a debit, in the currency of the transaction */
  amount: number;
  entity?: string;
  /** whose books it is in, when not those of the transaction */
  subsidiary?: string;
  travel?: string;
  tax?: number;
  isTax?: boolean;
  memo?: string;
  /** what is still owed on a payable line */
  unpaid?: number;
  /** the day something was last paid on it */
  paidOn?: string;
};

export type FakeTransaction = {
  id: string;
  type:
    | 'ExpRept'
    | 'Journal'
    | 'VendBill'
    | 'VendCred'
    | 'VendPymt'
    | 'VPrep'
    | 'CustInvc'
    | 'SalesOrd';
  number: string;
  externalId?: string;
  date: string;
  dueDate?: string;
  closedOn?: string;
  entity?: string;
  subsidiary: string;
  currency: string;
  exchangeRate?: number;
  memo?: string;
  status: string;
  posted: boolean;
  voided?: boolean;
  /** true: somebody stopped its payment, so NetSuite takes none */
  onHold?: boolean;
  /** true: the role may no longer see it, which a query does not say */
  hidden?: boolean;
  lines: FakeLine[];
  /** what nobody set off yet of a credit or an advance */
  unused?: number;
  /** the lines of an expense report as its REST record gives them */
  expenseItems?: Record<string, unknown>[];
  /** the id of the form it was made with */
  form?: string;
  /** what the Israeli forms have fields for; any other form loses them */
  israeli?: { receipts?: number; batchName?: string; withheld?: number };
  /** what a payment settled, and of which lines */
  applied?: Array<{ transaction: FakeTransaction; line: FakeLine; amount: number }>;
};

type FakeForm = { id: string; name: string };

type FakeAccount = {
  id: string;
  number: string;
  name: string;
  type: string;
  currency?: string;
  /** the companies that can use it; all of them when it is left out */
  subsidiary?: string;
  /** marked for elimination: a line on it says which other company it is about */
  eliminate?: boolean;
};

/** A customer or a vendor that stands for one company in the books of another */
type FakePartner = { kind: 'customer' | 'vendor'; id: string; company: string; subsidiary: string };

type FakeEmployee = {
  id: string;
  name: string;
  firstName: string;
  lastName: string;
  email?: string;
  supervisor?: string;
  subsidiary: string;
  isInactive?: boolean;
  /** the only currencies they can be owed money in; any when it is left out */
  currencies?: string[];
};

type FakePayee = {
  id: string;
  name: string;
  legalName?: string;
  taxId?: string;
  bankCode?: string;
  branch?: string;
  account?: string;
  method?: string;
  withholding?: string;
};

type Row = Record<string, string | number | boolean | null | undefined>;
type Body = Record<string, unknown>;

export type FakeWrite = { type: string; externalId: string; replace: string | null; body: Body };

const PENDING_APPROVAL = 'Pending Approval';

const TYPE_NAMES: Record<FakeTransaction['type'], string> = {
  ExpRept: 'Expense Report',
  Journal: 'Journal',
  VendBill: 'Bill',
  VendCred: 'Bill Credit',
  VendPymt: 'Bill Payment',
  VPrep: 'Vendor Prepayment',
  CustInvc: 'Invoice',
  SalesOrd: 'Sales Order',
};

const refId = (value: unknown): string | undefined => (value as { id?: string } | undefined)?.id;
const amountOf = (value: unknown): number => Number(value ?? 0);
const cents = (value: number): number => Math.round(value * 100) / 100;

/** A key the connection can sign with; nobody checks the signature here */
export const FAKE_NETSUITE_KEY = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
}).privateKey;

export class FakeNetSuite {
  readonly subsidiaries = [
    { id: '1', name: 'Example Holdings', country: 'US', currency: 'USD' },
    { id: '2', name: 'Example Israel', country: 'IL', currency: 'ILS', parent: '1' },
  ];
  readonly currencies = [
    { id: '1', symbol: 'USD' },
    { id: '4', symbol: 'EUR' },
    { id: '5', symbol: 'ILS' },
  ];
  readonly accounts: FakeAccount[] = [
    { id: '20', number: '2000', name: 'Accounts Payable', type: 'AcctPay' },
    { id: '21', number: '2010', name: 'Accounts Payable Employees', type: 'AcctPay' },
    { id: '30', number: '1200', name: 'Accounts Receivable', type: 'AcctRec' },
    { id: '10', number: '1000', name: 'Example Bank ILS', type: 'Bank', currency: 'ILS' },
    { id: '11', number: '1010', name: 'Payments Clearing', type: 'Bank' },
    { id: '12', number: '2200', name: 'Example Card ILS', type: 'CredCard', currency: 'ILS' },
    { id: '60', number: '6000', name: 'Travel: Hotels', type: 'Expense' },
    { id: '61', number: '6010', name: 'Travel: Flights', type: 'Expense' },
    { id: '62', number: '6020', name: 'Office Supplies', type: 'Expense' },
    { id: '63', number: '6030', name: 'Travel: Meals', type: 'Expense' },
    { id: '69', number: '6900', name: 'Excess Travel Expenses', type: 'Expense' },
    { id: '80', number: '8000', name: 'VAT on Purchases', type: 'OthCurrAsset' },
    {
      id: '90',
      number: '1900',
      name: 'Owed by Group Companies',
      type: 'OthCurrAsset',
      eliminate: true,
    },
    { id: '91', number: '2900', name: 'Owed to Group Companies', type: 'OthCurrLiab' },
  ];
  readonly partners: FakePartner[] = [];
  readonly categories = [
    { id: '1', name: 'Hotel', account: '60', subsidiary: '1, 2' },
    { id: '2', name: 'Flight', account: '61', subsidiary: '1, 2' },
    { id: '3', name: 'Office supplies', account: '62', subsidiary: '2' },
    { id: '4', name: 'Meals', account: '63', subsidiary: '1, 2' },
    { id: '5', name: 'Meals of Holdings', account: '63', subsidiary: '1' },
  ];
  readonly taxCodes = [
    { id: '100', name: 'Regular input', rate: '18.00%', available: 'PURCHASE', subsidiary: '2' },
    { id: '101', name: 'Petty cash', rate: '18.00%', available: 'PURCHASE', subsidiary: '2' },
    { id: '102', name: 'No tax', rate: '0.00%', available: 'BOTH', subsidiary: '1' },
    { id: '103', name: 'Regular output', rate: '18.00%', available: 'SALE', subsidiary: '2' },
  ];
  /** The forms of each record type; the first is the one NetSuite takes when none is named */
  readonly forms: Record<'expenseReport' | 'journalEntry' | 'vendorPayment', FakeForm[]> = {
    expenseReport: [
      { id: '201', name: 'Standard Expense Report' },
      { id: '202', name: 'IL Expense Report' },
    ],
    journalEntry: [
      { id: '211', name: 'Standard Journal Entry' },
      { id: '212', name: 'IL Journal Entry' },
    ],
    vendorPayment: [
      { id: '221', name: 'Standard Bill Payment' },
      { id: '222', name: 'IL Bill Payment' },
    ],
  };
  readonly employees: FakeEmployee[] = [];
  readonly vendors: FakePayee[] = [];
  /** withholding certificates of vendors; the rate is a fraction */
  readonly certificates: Array<{ vendor: string; from: string; to: string; rate: number }> = [];
  readonly employeeBanks = new Map<string, FakePayee>();
  readonly travelRecords = new Map<string, Row & { id: string; externalid?: string }>();
  readonly transactions = new Map<string, FakeTransaction>();
  /** every record that was written, in order */
  readonly writes: FakeWrite[] = [];
  readonly queries: string[] = [];

  /** Countries of Travel Records by NetSuite's own ids, and as it names them */
  readonly countries: Record<string, string> = {
    '57': 'Germany',
    '75': 'France',
    '230': 'United States',
  };

  readonly customers: Array<{ id: string; name: string }> = [];

  /** false: the role may not read customers and vendors */
  partnersReadable = true;

  /** false: the role may not read tax codes, so NetSuite says there is no such record */
  taxCodesReadable = true;
  /** false: the role may not read withholding certificates */
  certificatesReadable = true;
  /** false: the role may not read invoices */
  invoicesReadable = true;
  /** false: the Israeli localization has no field for the number of receipts */
  receiptsReadable = true;

  private failure: { type: string; status: number; code: string; detail: string } | null = null;
  private unanswered: {
    type: string;
    status: number | null;
    keep: (write: () => void) => void;
  } | null = null;
  private nextId = 5000;

  constructor(readonly accountId: string) {}

  readonly host = () =>
    `${this.accountId.toLowerCase().replaceAll('_', '-')}.suitetalk.api.netsuite.com`;

  /** Called for every record that is sent, before NetSuite takes or refuses it */
  onWrite: (externalId: string) => void | Promise<void> = () => {};

  /** Called for every query and every record that is read; an answer it gives is NetSuite's */
  onRead: (what: string) => Response | void | Promise<Response | void> = () => {};

  /**
   * The next write of this type gets no answer, as when the connection breaks, or only `status`, as
   * from a gateway that gave up waiting. NetSuite takes the record all the same, once the function
   * that this returns is called.
   */
  loseNextAnswer(type: string, status: number | null = null): () => void {
    let arrive = (): void => {
      throw new Error(`No ${type} was sent`);
    };
    this.unanswered = {
      type,
      status,
      keep: write => {
        arrive = write;
      },
    };
    return () => arrive();
  }

  /** The next write of this type is refused with these words */
  refuseNext(type: string, detail: string, code = 'USER_ERROR', status = 400) {
    this.failure = { type, status, code, detail };
  }

  id(): string {
    this.nextId += 1;
    return String(this.nextId);
  }

  add(transaction: Omit<FakeTransaction, 'id'> & { id?: string }): FakeTransaction {
    const added = { ...transaction, id: transaction.id ?? this.id() };
    this.transactions.set(added.id, added);
    return added;
  }

  byExternalId(externalId: string): FakeTransaction | undefined {
    return [...this.transactions.values()].find(({ externalId: own }) => own === externalId);
  }

  /** Pays what a transaction owes, as the business does on NetSuite's own screens */
  pay(id: string, date: string, entity?: string) {
    const transaction = this.transactions.get(id)!;
    for (const line of transaction.lines) {
      if (line.unpaid !== undefined && (!entity || line.entity === entity)) {
        line.unpaid = 0;
        line.paidOn = date;
      }
    }
    if (transaction.lines.every(line => !line.unpaid)) {
      transaction.closedOn = date;
      if (transaction.type !== 'Journal') {
        transaction.status = 'Paid In Full';
      }
    }
  }

  /**
   * Voids a payment or an entry, as a person does in NetSuite: what it paid is owed again. NetSuite
   * then says yes to whatever is sent under its external id, and leaves it as it is.
   */
  void(id: string) {
    const voided = this.transactions.get(id)!;
    voided.voided = true;
    voided.status = 'Voided';
    for (const { transaction, line, amount } of voided.applied ?? []) {
      line.unpaid = cents((line.unpaid ?? 0) + amount);
      line.paidOn = undefined;
      transaction.closedOn = undefined;
      transaction.status = 'Open';
    }
  }

  /** Approves a journal entry that waits for it, which puts it in the books */
  approve(id: string) {
    Object.assign(this.transactions.get(id)!, approval({ approved: true }));
  }

  /** Stands in for `fetch`; only requests to this account reach it */
  readonly fetch = async (
    input: RequestInfo | URL,
    init: RequestInit = {},
  ): Promise<Response | null> => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host !== this.host()) {
      return null;
    }
    const path = decodeURIComponent(url.pathname.replace('/services/rest/', ''));
    if (path === 'auth/oauth2/v1/token') {
      return Response.json({ access_token: 'example-token', expires_in: 3600 });
    }
    if (path === 'query/v1/suiteql') {
      const { q } = JSON.parse(String(init.body)) as { q: string };
      this.queries.push(q);
      return (await this.onRead(q)) ?? this.answer(q);
    }
    const [, , type, key] = path.split('/') as [string, string, string, string];
    if (init.method === 'POST' && isQuestion(init)) {
      return this.options(type, url, JSON.parse(String(init.body)) as Body);
    }
    if (init.method === 'PUT') {
      const externalId = key.replace(/^eid:/, '');
      await this.onWrite(externalId);
      const write = () => this.put(type, externalId, url, JSON.parse(String(init.body)) as Body);
      if (this.unanswered?.type === type) {
        const { status, keep } = this.unanswered;
        keep(write);
        this.unanswered = null;
        if (status) {
          return new Response('<h1>Bad Gateway</h1>', { status });
        }
        throw new TypeError('terminated');
      }
      return write();
    }
    const instead = await this.onRead(path);
    if (instead) {
      return instead;
    }
    const own = this.transactions.get(key);
    const typeOf = {
      expenseReport: 'ExpRept',
      journalEntry: 'Journal',
      advintercompanyjournalentry: 'Journal',
    }[type];
    if (own && typeOf === own.type) {
      return own.hidden
        ? problem(
            400,
            'USER_ERROR',
            'Error while accessing a resource. Permission Violation: The restrictions on your role deny you access to this record.',
          )
        : Response.json({ id: own.id, expense: { items: own.expenseItems ?? [] } });
    }
    return problem(404, 'NONEXISTENT_ID', `The record does not exist: ${path}`);
  };

  /** What a field of a new record can be set to; nothing is created */
  private options(type: string, url: URL, body: Body): Response {
    const forms = this.forms[type as keyof typeof this.forms];
    const field = url.searchParams.get('fields')!;
    if (!forms || field !== 'customForm') {
      throw new Error(`The fake NetSuite does not know the options of ${field} on ${type}`);
    }
    const needed = { expenseReport: null, journalEntry: 'subsidiary', vendorPayment: 'entity' }[
      type as keyof typeof this.forms
    ];
    if (needed && !refId(body[needed])) {
      return problem(400, 'USER_ERROR', `Please enter a value for [${needed}].`);
    }
    return Response.json({
      [field.toLowerCase()]: {
        _selectOptions: {
          items: forms.map(({ id, name }) => ({ id, refName: name })),
          count: forms.length,
          hasMore: false,
        },
      },
    });
  }

  /** The form a record is made with, and the Israeli fields when it is an Israeli one */
  private formOf(
    type: keyof typeof this.forms,
    body: Body,
  ): Pick<FakeTransaction, 'form' | 'israeli'> {
    const chosen = refId(body.customForm);
    const form = this.forms[type].find(({ id }) => id === (chosen ?? this.forms[type][0]!.id));
    if (!form) {
      throw new Refusal(invalidField(chosen!, 'customform'));
    }
    const optional = (value: unknown) => (value == null ? undefined : Number(value));
    return {
      form: form.id,
      israeli: form.name.startsWith('IL ')
        ? {
            receipts: optional(body.custbody_il_inv_quantity_for_vat),
            batchName: body.custbody_il_eft_name as string | undefined,
            withheld: optional(body.custbody_il_wht_totalamount),
          }
        : {},
    };
  }

  private answer(query: string): Response {
    const table = /FROM\s+(\w+)/.exec(query)?.[1];
    switch (table) {
      case 'subsidiary':
        return rows(
          this.subsidiaries.map(subsidiary => ({ ...subsidiary, iselimination: 'F' })),
        );
      case 'currency':
        return rows(this.currencies);
      case 'account':
        return rows(
          this.accounts
            .filter(({ id }) => idsOf(query, 'a.id')?.includes(id) ?? true)
            .map(account => ({
              id: account.id,
              acctnumber: account.number,
              name: account.name,
              accttype: account.type,
              currency: account.currency,
              subsidiary: this.companiesOf(account).join(', '),
              eliminate: account.eliminate ? 'T' : 'F',
              isinactive: 'F',
            })),
        );
      case 'expensecategory':
        return rows(
          this.categories.map(({ id, name, account, subsidiary }) => ({
            id,
            name,
            subsidiary,
            expenseacct: account,
            accountname: this.account(account).name,
            isinactive: 'F',
          })),
        );
      case 'salestaxitem':
        return this.taxCodesReadable
          ? rows(
              this.taxCodes.map(taxCode => ({
                ...taxCode,
                includechildren: 'T',
                nexuscountry: 'IL',
                isinactive: 'F',
              })),
            )
          : problem(400, 'INVALID_PARAMETER', 'Record "salestaxitem" was not found.');
      case 'employee':
        return query.includes('customrecord_il_bank')
          ? rows(payees([...this.employeeBanks.values()], query))
          : rows(
              this.employees.map(employee => ({
                id: employee.id,
                entityid: employee.name,
                firstname: employee.firstName,
                lastname: employee.lastName,
                email: employee.email,
                subsidiary: employee.subsidiary,
                supervisor: employee.supervisor,
                isinactive: employee.isInactive ? 'T' : 'F',
              })),
            );
      case 'customer':
      case 'vendor':
        if (query.includes('representingsubsidiary')) {
          return this.partnersReadable
            ? rows(
                this.partners
                  .filter(({ kind }) => kind === table)
                  .map(({ id, company, subsidiary }) => ({ id, company, subsidiary })),
              )
            : problem(400, 'INVALID_PARAMETER', `Record '${table}' was not found.`);
        }
        return rows(payees(this.vendors, query));
      case 'customrecord_il_wht_certificates': {
        const vendors = idsOf(query, 'c.custrecord_il_tax_certificates_key')!;
        return this.certificatesReadable
          ? rows(
              this.certificates
                .filter(({ vendor }) => vendors.includes(vendor))
                .map(({ vendor, from, to, rate }) => ({ vendor, fromdate: from, todate: to, rate })),
            )
          : problem(400, 'INVALID_PARAMETER', `Record '${table}' was not found.`);
      }
      case 'customrecord_il_travel_record':
        return rows(this.travelRecordRows(query));
      case 'transactionline':
      case 'transaction':
        if (query.includes("t.type = 'CustInvc'") && !this.invoicesReadable) {
          return problem(400, 'INVALID_PARAMETER', 'Record "transaction" was not found.');
        }
        if (query.includes('custbody_il_inv_quantity_for_vat')) {
          return this.receiptsReadable
            ? rows(
                idsOf(query, 't.id')!.flatMap(id => {
                  const own = this.transactions.get(id);
                  return own ? [{ id, receipts: own.israeli?.receipts }] : [];
                }),
              )
            : problem(500, 'UNEXPECTED_ERROR', 'An unexpected error occurred.');
        }
        return rows(this.transactionRows(query));
      default:
        throw new Error(`The fake NetSuite does not know this query:\n${query}`);
    }
  }

  private account(id: string): FakeAccount {
    const account = this.accounts.find(({ id: own }) => own === id);
    if (!account) {
      throw new Error(`The fake NetSuite has no account ${id}`);
    }
    return account;
  }

  private currencyCode(id: string): string {
    return this.currencies.find(currency => currency.id === id)!.symbol;
  }

  private entityName(id: string | undefined): string | undefined {
    return [...this.employees, ...this.vendors, ...this.customers].find(entity => entity.id === id)?.name;
  }

  private travelRecordRows(query: string): Row[] {
    const ids = idsOf(query, 'r.id');
    const [from, to] = datesOf(query).toReversed();
    return [...this.travelRecords.values()]
      .filter(record =>
        ids
          ? ids.includes(record.id)
          : String(record.fromdate) <= to! && String(record.todate) >= from!,
      )
      .map(record => ({ ...record, employeename: this.entityName(String(record.employee)) }));
  }

  private transactionRows(query: string): Row[] {
    const all = [...this.transactions.values()].filter(({ hidden }) => !hidden);
    const externalIds = /t\.externalid IN \(([^)]+)\)/.exec(query)?.[1];
    if (externalIds) {
      return all
        .filter(own => own.externalId && externalIds.includes(`'${own.externalId}'`))
        .map(own => ({
          id: own.id,
          externalid: own.externalId,
          voided: own.voided ? 'T' : 'F',
        }));
    }
    const [from, to] = datesOf(query);
    const inRange = ({ date }: FakeTransaction) => (!from || date >= from) && (!to || date <= to);
    const starts = [...query.matchAll(/t\.externalid LIKE '([^']+)%'/g)].map(([, start]) => start!);
    const isAsked = ({ externalId }: FakeTransaction) =>
      starts.some(start => externalId?.startsWith(start));

    if (query.includes('transactionaccountingline')) {
      const travel = idsOf(query, 'tl.custcol_il_travel');
      const accounts = idsOf(query, 'a.id');
      const withReports = query.includes("t.type = 'ExpRept'");
      const payable = /payable\.expenseaccount = (\d+)/.exec(query)?.[1];
      return all
        .filter(own => !own.voided && inRange(own))
        .filter(own => own.posted || (own.status === PENDING_APPROVAL && isAsked(own)))
        .filter(
          own =>
            !payable ||
            (own.type === 'Journal' &&
              own.lines.some(line => line.account === payable && line.entity && line.amount < 0)),
        )
        .flatMap(own =>
          own.lines
            .filter(line => {
              if (travel) {
                return !!line.travel && travel.includes(line.travel);
              }
              if (query.includes('custcol_il_travel IS NOT NULL')) {
                return (
                  !!line.travel ||
                  !!accounts?.includes(line.account) ||
                  (withReports && own.type === 'ExpRept')
                );
              }
              return true;
            })
            .map(line => this.postedRow(own, line)),
        );
    }
    if (starts.length > 0) {
      return all.filter(isAsked).map(own => ({
        id: own.id,
        tranid: own.number,
        externalid: own.externalId,
        voided: own.voided ? 'T' : 'F',
      }));
    }
    if (query.includes("t.type = 'ExpRept'")) {
      return all
        .filter(own => own.type === 'ExpRept' && inRange(own))
        .map(own => ({
          id: own.id,
          tranid: own.number,
          trandate: own.date,
          entity: own.entity,
          employeename: this.entityName(own.entity),
          subsidiary: own.subsidiary,
          currency: this.currencyCode(own.currency),
          foreigntotal: this.owedLines(own).reduce((sum, line) => sum + line.amount, 0),
          memo: own.memo,
          status: `${TYPE_NAMES[own.type]} : ${own.status}`,
          externalid: own.externalId,
        }));
    }
    if (query.includes("accountinglinetype = 'ACCOUNTSPAYABLE'")) {
      const ids = idsOf(query, 't.id')!;
      return all.filter(({ id }) => ids.includes(id)).flatMap(own => this.stateRows(own, query));
    }
    if (query.includes("t.type = 'CustInvc'") || query.includes("t.type = 'SalesOrd'")) {
      const orders = query.includes("t.type = 'SalesOrd'");
      const subsidiaries = idsOf(query, 'tl.subsidiary');
      return all
        .filter(own => own.type === (orders ? 'SalesOrd' : 'CustInvc') && !own.voided)
        .filter(own => !subsidiaries || subsidiaries.includes(own.subsidiary))
        .filter(own => (orders ? !['C', 'G', 'H'].includes(own.status) : own.posted))
        .flatMap(own =>
          own.lines
            .filter(line => orders || (line.unpaid ?? 0) > 0)
            .map(line => ({
              id: own.id,
              tranid: own.number,
              trandate: own.date,
              entity: own.entity,
              entityname: this.entityName(own.entity),
              currency: this.currencyCode(own.currency),
              amount: orders ? line.amount : line.unpaid,
            })),
        );
    }
    if (query.includes('foreignpaymentamountunused')) {
      const entities = idsOf(query, 't.entity')!;
      const credits = all.filter(
        ({ entity, unused, voided }) => entity && unused && !voided && entities.includes(entity),
      );
      const payees = Map.groupBy(credits, own => `${own.entity}/${own.subsidiary}/${own.currency}`);
      return [...payees.values()].map(owed => ({
        entity: owed[0]!.entity,
        subsidiary: owed[0]!.subsidiary,
        currency: this.currencyCode(owed[0]!.currency),
        unused: cents(owed.reduce((sum, { unused }) => sum + unused!, 0)),
      }));
    }
    if (query.includes("a.accttype = 'AcctPay'")) {
      const ids = idsOf(query, 't.id');
      const withoutHeld = query.includes("COALESCE(t.paymenthold, 'F') = 'F'");
      return all
        .filter(own => own.posted && !own.voided && !(withoutHeld && own.onHold))
        .filter(own => (ids ? ids.includes(own.id) : !from || (own.dueDate ?? own.date) <= from))
        .flatMap(own =>
          this.owedLines(own)
            .filter(line => line.entity && (this.unpaid(own, line, query) ?? 0) > 0)
            .map(line => ({
              id: own.id,
              line: line.line,
              type: own.type,
              tranid: own.number,
              trandate: own.date,
              duedate: own.dueDate,
              entity: line.entity,
              entityname: this.entityName(line.entity),
              account: line.account,
              acctnumber: this.account(line.account).number,
              subsidiary: own.subsidiary,
              currency: this.currencyCode(own.currency),
              total: Math.abs(line.amount),
              unpaid: this.unpaid(own, line, query),
              onhold: own.onHold ? 'T' : 'F',
              memo: own.memo,
            })),
        );
    }
    if (query.includes('tl.taxcode')) {
      return [{ id: '101', name: 'Petty cash', subsidiary: '2', rate: '0.18', isinactive: 'F' }];
    }
    throw new Error(`The fake NetSuite does not know this query:\n${query}`);
  }

  private companiesOf({ subsidiary }: FakeAccount): string[] {
    return subsidiary?.split(', ') ?? this.subsidiaries.map(({ id }) => id);
  }

  private owedLines(transaction: FakeTransaction): FakeLine[] {
    return transaction.lines.filter(
      line => this.account(line.account).type === 'AcctPay' && line.amount < 0,
    );
  }

  /** NetSuite has no amount unpaid for a journal entry until something was paid on it */
  private unpaid(own: FakeTransaction, line: FakeLine, query: string): number | undefined {
    const isEmpty = own.type === 'Journal' && line.unpaid === Math.abs(line.amount);
    return isEmpty && !query.includes(STILL_OWED) ? undefined : line.unpaid;
  }

  private stateRows(own: FakeTransaction, query: string): Row[] {
    const common = {
      id: own.id,
      tranid: own.number,
      status: `${TYPE_NAMES[own.type]} : ${own.status}`,
      posting: own.posted ? 'T' : 'F',
      voided: own.voided ? 'T' : 'F',
      trandate: own.date,
      duedate: own.dueDate,
      closedate: own.closedOn,
      currency: this.currencyCode(own.currency),
    };
    const owed = Map.groupBy(this.owedLines(own), line => line.entity ?? own.entity);
    if (owed.size === 0) {
      return [{ ...common, entity: own.entity }];
    }
    return [...owed].map(([entity, lines]) => ({
      ...common,
      entity,
      total: cents(lines.reduce((sum, line) => sum + Math.abs(line.amount), 0)),
      unpaid: lines.some(line => this.unpaid(own, line, query) === undefined)
        ? null
        : cents(lines.reduce((sum, line) => sum + (line.unpaid ?? 0), 0)),
      lastpaidon: lines
        .map(line => line.paidOn)
        .sort()
        .at(-1),
    }));
  }

  private postedRow(own: FakeTransaction, line: FakeLine): Row {
    const account = this.account(line.account);
    const rate = own.exchangeRate ?? 1;
    const subsidiary = line.subsidiary ?? own.subsidiary;
    return {
      transaction: own.id,
      line: line.line,
      type: own.type,
      typename: TYPE_NAMES[own.type],
      tranid: own.number,
      externalid: own.externalId,
      trandate: own.date,
      status: `${TYPE_NAMES[own.type]} : ${own.status}`,
      posting: own.posted ? 'T' : 'F',
      entity: line.entity,
      entityname: this.entityName(line.entity),
      headerentity: own.entity,
      headerentityname: this.entityName(own.entity),
      account: line.account,
      acctnumber: account.number,
      accountname: `${account.number} ${account.name}`,
      accttype: account.type,
      memo: line.memo,
      headermemo: own.memo,
      travel: line.travel,
      debit: line.amount > 0 ? cents(line.amount * rate) : null,
      credit: line.amount < 0 ? cents(-line.amount * rate) : null,
      foreignamount: line.amount,
      tax1amt: line.tax,
      currency: this.currencyCode(own.currency),
      exchangerate: rate,
      taxline: line.isTax ? 'T' : 'F',
      subsidiary,
      subsidiaryname: this.subsidiaries.find(({ id }) => id === subsidiary)?.name,
    };
  }

  private put(type: string, externalId: string, url: URL, body: Body): Response {
    if (this.failure?.type === type) {
      const { status, code, detail } = this.failure;
      this.failure = null;
      return problem(status, code, detail);
    }
    this.writes.push({ type, externalId, replace: url.searchParams.get('replace'), body });
    try {
      const id = this.store(type, externalId, body);
      return new Response(null, {
        status: 204,
        headers: { location: `https://${this.host()}/services/rest/record/v1/${type}/${id}` },
      });
    } catch (error) {
      if (error instanceof Refusal) {
        return problem(400, 'USER_ERROR', error.message);
      }
      throw error;
    }
  }

  private checkCurrency(employeeId: string | undefined, currencyId: string, field: string): void {
    const employee = this.employees.find(({ id }) => id === employeeId);
    if (employee?.currencies && !employee.currencies.includes(currencyId)) {
      throw new Refusal(invalidField(field === 'entity' ? employee.id : currencyId, field));
    }
  }

  /** Those of the parent are for its children too */
  private checkTaxCode(id: string | undefined, subsidiary: string): void {
    const taxCode = this.taxCodes.find(code => code.id === id);
    if (id && (!taxCode || taxCode.available === 'SALE' || taxCode.subsidiary > subsidiary)) {
      throw new Refusal(`Invalid taxcode reference key ${id} for subsidiary ${subsidiary}.`);
    }
  }

  private countryName(id: string | undefined): string | null {
    if (id && !(id in this.countries)) {
      throw new Refusal(invalidField(id, 'custrecord_travel_destination_country'));
    }
    return id ? this.countries[id]! : null;
  }

  private store(type: string, externalId: string, body: Body): string {
    switch (type) {
      case 'customrecord_il_travel_record': {
        const existing = [...this.travelRecords.values()].find(
          record => record.externalid === externalId,
        );
        const id = existing?.id ?? this.id();
        this.travelRecords.set(id, {
          id,
          externalid: externalId,
          name: String(body.name),
          employee: refId(body.custrecord_travel_employee_name),
          country: refId(body.custrecord_travel_destination_country),
          countryname: this.countryName(refId(body.custrecord_travel_destination_country)),
          city: body.custrecord_travel_destination_city as string | null,
          fromdate: String(body.custrecord_travel_from_date),
          todate: String(body.custrecord_travel_to_date),
          comments: body.custrecord_travel_free_text as string | null,
        });
        return id;
      }
      case 'expenseReport':
        return this.storeExpenseReport(externalId, body);
      case 'journalEntry':
        return this.storeJournal(externalId, body);
      case 'advintercompanyjournalentry':
        return this.storeGroupJournal(externalId, body);
      case 'vendorPayment':
        return this.storePayment(externalId, body);
      default:
        throw new Error(`The fake NetSuite does not know how to write ${type}`);
    }
  }

  private storeExpenseReport(externalId: string, body: Body): string {
    const items = (body.expense as { items: Body[] }).items;
    const employee = refId(body.entity)!;
    const subsidiary = refId(body.subsidiary) ?? '2';
    this.checkCurrency(employee, refId(body.expensereportcurrency)!, 'expensereportcurrency');
    const existing = this.byExternalId(externalId);
    // what it owes is always line 0
    const firstLine = Math.max(nextLine(existing), 1);
    const lines: FakeLine[] = items.map((item, index) => {
      const category = this.categories.find(({ id }) => id === refId(item.category));
      if (category && !category.subsidiary.split(', ').includes(subsidiary)) {
        throw new Refusal(invalidField(category.id, 'category'));
      }
      this.checkTaxCode(refId(item.taxCode), subsidiary);
      return {
        line: firstLine + index,
        account: category?.account ?? refId(item.expenseaccount)!,
        amount: amountOf(item.amount),
        tax: item.tax1Amt === undefined ? undefined : amountOf(item.tax1Amt),
        travel: refId(item.custcol_il_travel),
        memo: item.memo as string,
      };
    });
    if (existing?.voided) {
      return existing.id;
    }
    const total = cents(lines.reduce((sum, line) => sum + line.amount + (line.tax ?? 0), 0));
    const approved = body.accountingapproval === true;
    return this.add({
      ...this.formOf('expenseReport', body),
      id: existing?.id,
      type: 'ExpRept',
      number: existing?.number ?? `EXP${this.nextId}`,
      externalId,
      date: String(body.tranDate),
      dueDate: String(body.duedate),
      entity: employee,
      subsidiary,
      currency: refId(body.expensereportcurrency)!,
      memo: body.memo as string,
      status: approved ? 'Approved by Accounting' : 'Pending Accounting Approval',
      posted: approved,
      lines: [
        ...lines,
        {
          line: 0,
          account: refId(body.account) ?? '20',
          entity: employee,
          amount: -total,
          unpaid: total,
        },
      ],
      expenseItems: items.map((item, index) => ({ ...item, line: firstLine + index })),
    }).id;
  }

  private storeJournal(externalId: string, body: Body): string {
    const items = (body.line as { items: Body[] }).items;
    const net = items.reduce(
      (sum, item) =>
        sum + amountOf(item.debit) - amountOf(item.credit) + amountOf(item.tax1Amt as number),
      0,
    );
    if (Math.abs(net) > 0.004) {
      throw new Error(`A journal entry that does not balance was sent: ${JSON.stringify(body)}`);
    }
    for (const item of items) {
      this.checkTaxCode(refId(item.taxCode), refId(body.subsidiary)!);
      this.checkCurrency(refId(item.entity), refId(body.currency)!, 'entity');
    }
    const existing = this.byExternalId(externalId);
    if (existing?.voided) {
      return existing.id;
    }
    if (existing && existing.subsidiary !== refId(body.subsidiary)) {
      throw new Refusal(
        'Error while accessing a resource. Cannot change Subsidiary as there exist lines with entries that either refer to or depend on the previously selected value. Please remove these first if you want to make this change.',
      );
    }
    const firstLine = nextLine(existing);
    return this.add({
      ...this.formOf('journalEntry', body),
      id: existing?.id,
      type: 'Journal',
      number: existing?.number ?? `JE${this.nextId}`,
      externalId,
      date: String(body.tranDate),
      subsidiary: refId(body.subsidiary)!,
      currency: refId(body.currency)!,
      memo: body.memo as string,
      ...approval(body),
      lines: items.map((item, index) => {
        const amount = cents(amountOf(item.debit) - amountOf(item.credit));
        const entity = refId(item.entity);
        return {
          line: firstLine + index,
          account: refId(item.account)!,
          amount,
          entity,
          travel: refId(item.custcol_il_travel),
          tax: item.tax1Amt === undefined ? undefined : amountOf(item.tax1Amt),
          memo: item.memo as string,
          ...(entity && amount < 0 ? { unpaid: -amount } : {}),
        };
      }),
    }).id;
  }

  /** An entry between companies, whose lines balance in the books of each */
  private storeGroupJournal(externalId: string, body: Body): string {
    const from = refId(body.subsidiary)!;
    const others = (body.toSubsidiaries as { items: unknown[] }).items.map(refId);
    const existing = this.byExternalId(externalId);
    const firstLine = nextLine(existing);
    const lines: FakeLine[] = (body.line as { items: Body[] }).items.map((item, index) => {
      const subsidiary = refId(item.lineSubsidiary)!;
      const account = this.account(refId(item.account)!);
      if (!this.companiesOf(account).includes(subsidiary)) {
        throw new Refusal(invalidField(account.id, 'account'));
      }
      this.checkOtherCompany(item, account, subsidiary, [from, ...others]);
      return {
        line: firstLine + index,
        account: account.id,
        amount: cents(amountOf(item.debit) - amountOf(item.credit)),
        entity: refId(item.entity),
        travel: refId(item.custcol_il_travel),
        memo: item.memo as string,
        subsidiary,
      };
    });
    for (const [subsidiary, own] of Map.groupBy(lines, line => line.subsidiary)) {
      if (Math.abs(own.reduce((sum, { amount }) => sum + amount, 0)) > 0.004) {
        throw new Error(`An entry that does not balance in ${subsidiary} was sent`);
      }
    }
    if (existing?.voided) {
      return existing.id;
    }
    return this.add({
      id: existing?.id,
      type: 'Journal',
      number: existing?.number ?? `ICJE${this.nextId}`,
      externalId,
      date: String(body.tranDate),
      subsidiary: from,
      currency: refId(body.currency)!,
      memo: body.memo as string,
      ...approval(body),
      lines,
    }).id;
  }

  /** What NetSuite asks a line between companies to say about the other one, which differs by account */
  private checkOtherCompany(
    item: Body,
    account: FakeAccount,
    subsidiary: string,
    companies: ReadonlyArray<string | undefined>,
  ): void {
    const other = refId(item.dueToFromSubsidiary);
    const kind = { AcctRec: 'customer', AcctPay: 'vendor' }[account.type];
    if (kind) {
      const partner = this.partners.find(
        own => own.kind === kind && own.id === refId(item.entity) && own.subsidiary === subsidiary,
      );
      if (!partner || !companies.includes(partner.company)) {
        throw new Refusal(
          'Accounts Receivable and Accounts Payable lines marked for elimination must specify an Intercompany Customer or Vendor.',
        );
      }
    } else if (account.eliminate && (!other || other === subsidiary || !companies.includes(other))) {
      throw new Refusal(
        'The Due To/From Subsidiary for the From Subsidiary lines must be one of the other subsidiaries used in the transaction.',
      );
    } else if (!account.eliminate && other) {
      throw new Refusal(invalidField(other, 'duetofromsubsidiary'));
    }
  }

  private storePayment(externalId: string, body: Body): string {
    // NetSuite says yes also when the payment was voided, and leaves it as it is
    const existing = this.byExternalId(externalId);
    if (existing) {
      return existing.id;
    }
    const account = refId(body.account)!;
    const type = this.accounts.find(({ id }) => id === account)?.type;
    if (type !== 'Bank' && type !== 'CredCard') {
      throw new Refusal(invalidField(account, 'account'));
    }
    const form = this.formOf('vendorPayment', body);
    const entity = refId(body.entity)!;
    let paid = 0;
    const settled: NonNullable<FakeTransaction['applied']> = [];
    const chosen = (body.apply as { items: Body[] }).items
      .filter(item => item.apply === true)
      .map(item => {
        const transaction = this.transactions.get(refId(item.doc)!)!;
        return {
          item,
          transaction,
          line: this.owedLines(transaction).find(own => own.entity === entity)!,
        };
      });
    if (chosen.some(({ transaction, line }) => transaction.onHold || !line.unpaid)) {
      throw new Refusal(
        'You have attempted an invalid sublist or line item operation. You are either trying to access a field on a non-existent line or you are trying to add or remove lines from a static sublist.',
      );
    }
    for (const { item, transaction, line } of chosen) {
      const open = line.unpaid!;
      // more than is owed is lowered to it without a word, first the discount
      const amount = Math.min(amountOf(item.amount), open);
      const applied = Math.min(cents(amount + amountOf(item.disc)), open);
      settled.push({ transaction, line, amount: applied });
      line.unpaid = cents(open - applied);
      line.paidOn = String(body.tranDate);
      paid = cents(paid + amount);
      if (transaction.lines.every(own => !own.unpaid)) {
        this.pay(transaction.id, String(body.tranDate));
      }
    }
    return this.add({
      ...form,
      type: 'VendPymt',
      number: `PAY${this.nextId}`,
      externalId,
      applied: settled,
      date: String(body.tranDate),
      entity,
      subsidiary: '2',
      currency: refId(body.currency)!,
      memo: body.memo as string,
      status: 'Not Deposited',
      posted: true,
      lines: [
        { line: 0, account, amount: -paid },
        { line: 1, account: refId(body.apAcct)!, amount: paid, entity },
      ],
    }).id;
  }
}

/** A journal entry is in the books only once somebody approved it */
function approval({ approved }: Body): Pick<FakeTransaction, 'status' | 'posted'> {
  return approved === true
    ? { status: 'Approved for Posting', posted: true }
    : { status: PENDING_APPROVAL, posted: false };
}

/** NetSuite makes all the lines anew when they are replaced, and never uses a number again */
function nextLine(existing: FakeTransaction | undefined): number {
  return Math.max(-1, ...(existing?.lines ?? []).map(({ line }) => line)) + 1;
}

/** The ids of an `IN (…)` on the column; null when the query has none */
function idsOf(query: string, column: string): string[] | null {
  const pattern = new RegExp(`${column.replace('.', '\\.')} IN \\(([\\d,\\s]+)\\)`);
  return pattern.exec(query)?.[1]?.split(/,\s*/) ?? null;
}

/** The dates in a query, in the order they are written */
function datesOf(query: string): string[] {
  return [...query.matchAll(/TO_DATE\('([^']+)'/g)].map(match => match[1]!);
}

function payees(all: readonly FakePayee[], query: string): Row[] {
  const ids = idsOf(query, 'v.id') ?? idsOf(query, 'e.id') ?? [];
  return all
    .filter(({ id }) => ids.includes(id))
    .map(payee => ({
      id: payee.id,
      legalname: payee.legalName,
      taxid: payee.taxId,
      bankcode: payee.bankCode,
      branch: payee.branch,
      account: payee.account,
      method: payee.method,
      withholding: payee.withholding,
    }));
}

function rows(items: readonly Row[]): Response {
  return Response.json({
    items: items.map(row => ({
      links: [],
      ...Object.fromEntries(
        Object.entries(row)
          .filter(([, value]) => value !== null && value !== undefined)
          .map(([key, value]) => [key, String(value)]),
      ),
    })),
    hasMore: false,
    count: items.length,
    offset: 0,
  });
}

/** Whether a request asks what a field can be set to, and creates nothing */
function isQuestion(init: RequestInit): boolean {
  return new Headers(init.headers).get('accept')?.includes('type=select-options') ?? false;
}

/** What NetSuite does not take, in its own words */
class Refusal extends Error {}

function invalidField(value: string, field: string): string {
  return `Error while accessing a resource. You have entered an Invalid Field Value ${value} for the following field: ${field}.`;
}

function problem(status: number, code: string, detail: string): Response {
  return Response.json(
    { title: 'Bad Request', status, 'o:errorDetails': [{ detail, 'o:errorCode': code }] },
    { status },
  );
}
