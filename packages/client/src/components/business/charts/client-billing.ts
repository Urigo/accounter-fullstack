export interface BillingContract {
  startDate: string;
  endDate: string;
  amount: { raw: number; currency: string };
  billingCycle: string;
  isActive: boolean;
}

export interface BillingDocument {
  id: string;
  documentType?: string | null;
  date?: string | null;
  amount?: { raw: number; currency: string } | null;
  vat?: { raw: number } | null;
  creditor?: { id: string } | null;
  debtor?: { id: string } | null;
  charge?: {
    id: string;
    transactions: readonly {
      id: string;
      effectiveDate?: string | null;
      eventDate: string;
      isFee?: boolean | null;
      amount: { raw: number };
    }[];
  } | null;
}

const toCents = (amount: number): number => Math.round(amount * 100) / 100 || 0;

/** Months since year 0, so months can be compared and counted */
const monthIndex = (date: string): number =>
  Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
const monthKey = (month: number): string =>
  `${String(Math.floor(month / 12)).padStart(4, '0')}-${String((month % 12) + 1).padStart(2, '0')}`;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Calendar days between two `YYYY-MM-DD` dates */
const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / DAY_MS);

/**
 * Whether we issued the document to the client. On a credit invoice the sides are the other way
 * round, as the money is.
 */
function isIssuedTo(document: BillingDocument, clientId: string): boolean {
  return document.documentType === 'CREDIT_INVOICE'
    ? document.creditor?.id === clientId
    : document.debtor?.id === clientId;
}

/** The client's documents by charge; a document without a charge stands alone. */
function byCharge(documents: readonly BillingDocument[], clientId: string): BillingDocument[][] {
  const charges = new Map<string, BillingDocument[]>();
  for (const document of documents) {
    if (document.date && isIssuedTo(document, clientId)) {
      const key = document.charge?.id ?? document.id;
      charges.set(key, [...(charges.get(key) ?? []), document]);
    }
  }
  return [...charges.values()];
}

const earliestDate = (documents: readonly BillingDocument[]): string | null =>
  documents.reduce<string | null>(
    (earliest, { date }) => (date && (!earliest || date < earliest) ? date : earliest),
    null,
  );

export interface ContractedMonth {
  /** `2026-07` */
  key: string;
  contracted: number;
  invoiced: number;
}

export interface ContractedComparison {
  currency: string;
  months: ContractedMonth[];
  /** Both up to and including the current month */
  contractedToDate: number;
  invoicedToDate: number;
}

/** Months shown before the current one, and the most shown after it */
const MONTHS_BACK = 11;
const MONTHS_AHEAD = 12;

/**
 * What the client's contracts say to bill each month, next to what was invoiced, before VAT. One
 * comparison per contract currency: the months of the last year, and those the contracts still
 * cover.
 *
 * An amount is in the month its document is dated: a month of a monthly contract is billed on the
 * first of the next one, as the server drafts it, and an annual contract when a year of it starts.
 */
export function compareContracted({
  contracts,
  documents,
  clientId,
  today,
}: {
  contracts: readonly BillingContract[];
  documents: readonly BillingDocument[];
  clientId: string;
  today: string;
}): ContractedComparison[] {
  const current = monthIndex(today);
  const first = current - MONTHS_BACK;

  const contracted = new Map<string, Map<number, number>>();
  for (const contract of contracts) {
    const isMonthly = contract.billingCycle === 'MONTHLY';
    const start = monthIndex(contract.startDate);
    let end = monthIndex(contract.endDate);
    const [startDay, endDay] = [contract.startDate, contract.endDate].map(date =>
      Number(date.slice(8, 10)),
    );
    // 15 January to 14 January is twelve months, not thirteen.
    if (isMonthly && end > start && startDay <= 28 && endDay <= startDay) {
      end -= 1;
    }
    if (!contract.isActive) {
      // Retired: nothing more is billed for it.
      end = Math.min(end, isMonthly ? current - 1 : current);
    } else if (isMonthly) {
      // A monthly contract past its end is billed until it is retired.
      end = Math.max(end, current - 1);
    }
    const months = contracted.get(contract.amount.currency) ?? new Map<number, number>();
    contracted.set(contract.amount.currency, months);
    for (let month = start; month <= end; month += isMonthly ? 1 : 12) {
      // An annual term that ends on the anniversary of its start does not start another year.
      if (
        !isMonthly &&
        month > start &&
        monthKey(month) + contract.startDate.slice(7) >= contract.endDate
      ) {
        break;
      }
      const billed = isMonthly ? month + 1 : month;
      months.set(billed, (months.get(billed) ?? 0) + contract.amount.raw);
    }
  }

  const invoiced = new Map<string, Map<number, number>>();
  for (const charge of byCharge(documents, clientId)) {
    const invoices = charge.filter(({ documentType }) => documentType !== 'PROFORMA');
    const proformas = charge.filter(({ documentType }) => documentType === 'PROFORMA');
    // An invoice that follows a proforma is issued when the proforma is paid, but it bills the
    // month of the proforma. A proforma not paid yet counts as billed.
    const billedOn = earliestDate(proformas);
    for (const { date, amount, vat, documentType } of invoices.length ? invoices : proformas) {
      if (!amount) {
        continue;
      }
      const net = Math.abs(amount.raw) - Math.abs(vat?.raw ?? 0);
      const month = monthIndex(billedOn && billedOn < date! ? billedOn : date!);
      const months = invoiced.get(amount.currency) ?? new Map<number, number>();
      invoiced.set(amount.currency, months);
      months.set(
        month,
        (months.get(month) ?? 0) + (documentType === 'CREDIT_INVOICE' ? -net : net),
      );
    }
  }

  return [...contracted].flatMap(([currency, contractedMonths]) => {
    const invoicedMonths = invoiced.get(currency) ?? new Map<number, number>();
    const lastContracted = [...contractedMonths.keys()].reduce((a, b) => Math.max(a, b), current);
    const last = Math.min(lastContracted, current + MONTHS_AHEAD);
    const months: ContractedMonth[] = [];
    let contractedToDate = 0;
    let invoicedToDate = 0;
    for (let month = first; month <= last; month++) {
      const entry = {
        key: monthKey(month),
        contracted: toCents(contractedMonths.get(month) ?? 0),
        invoiced: toCents(invoicedMonths.get(month) ?? 0),
      };
      months.push(entry);
      if (month <= current) {
        contractedToDate += entry.contracted;
        invoicedToDate += entry.invoiced;
      }
    }
    return months.some(month => month.contracted || month.invoiced)
      ? [
          {
            currency,
            months,
            contractedToDate: toCents(contractedToDate),
            invoicedToDate: toCents(invoicedToDate),
          },
        ]
      : [];
  });
}

/** One bill sent to the client: its charge's first invoice or proforma. */
export interface BillPayment {
  id: string;
  billedOn: string;
  /** Null while no payment is matched to it */
  paidOn: string | null;
  /** Days until its last payment, or until today while it waits; negative when paid in advance */
  days: number;
}

export interface PaymentTimes {
  /** Oldest first */
  bills: BillPayment[];
  /** Of the paid ones; null when none is */
  medianDays: number | null;
  waiting: number;
  /** Days the oldest one without a payment waits; null when none waits */
  longestWait: number | null;
}

/** The most bills shown: the latest */
const MAX_BILLS = 24;

/**
 * How long the client takes to pay: from the first invoice or proforma of each charge to the last
 * payment matched to it. A charge that was only ever billed by an invoice-receipt is left out, as
 * that is issued once paid, and so is one a credit invoice cancelled.
 */
export function paymentTimes(
  documents: readonly BillingDocument[],
  clientId: string,
  today: string,
): PaymentTimes {
  const bills = byCharge(documents, clientId)
    .flatMap((charge): BillPayment[] => {
      const billedOn = earliestDate(
        charge.filter(
          ({ documentType }) => documentType === 'INVOICE' || documentType === 'PROFORMA',
        ),
      );
      if (!billedOn || billedOn > today) {
        return [];
      }
      const payments = (charge[0].charge?.transactions ?? [])
        .filter(({ amount, isFee }) => amount.raw > 0 && !isFee)
        .map(({ effectiveDate, eventDate }) => effectiveDate ?? eventDate);
      const paidOn = payments.reduce<string | null>(
        (latest, date) => (!latest || date > latest ? date : latest),
        null,
      );
      if (!paidOn && charge.some(({ documentType }) => documentType === 'CREDIT_INVOICE')) {
        return [];
      }
      return [
        {
          id: charge[0].charge?.id ?? charge[0].id,
          billedOn,
          paidOn,
          days: daysBetween(billedOn, paidOn ?? today),
        },
      ];
    })
    .sort((a, b) => a.billedOn.localeCompare(b.billedOn))
    .slice(-MAX_BILLS);

  const paid = bills.filter(bill => bill.paidOn).map(bill => bill.days);
  const waits = bills.filter(bill => !bill.paidOn).map(bill => bill.days);
  return {
    bills,
    medianDays: median(paid),
    waiting: waits.length,
    longestWait: waits.length ? Math.max(...waits) : null,
  };
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}
