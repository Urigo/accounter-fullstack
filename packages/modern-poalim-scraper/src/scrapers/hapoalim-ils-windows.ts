import {
  addDays,
  differenceInCalendarDays,
  format,
  isSameDay,
  isValid,
  max,
  min,
  parse,
  startOfDay,
  subMonths,
} from 'date-fns';

/**
 * Reading the Poalim shekel statement (`current-account/transactions`) over any range of days.
 *
 * The bank answers with one page, the newest rows of the range, and says nothing about the rows it
 * left out: no link to a next page, no message. So the range is read in windows of a few months,
 * newest first, and a window that comes back as a full page is read again in halves, down to a
 * single day. Days that could not be read, or not in full, are named in `truncated`.
 *
 * The driver lives here, apart from the browser-driven scraper, so it can be exercised without a
 * bank session: see `__tests__`.
 */

/** The page size to ask for. A full page can hold a few rows more. */
export const ILS_PAGE_SIZE = 200;

/**
 * The page the personal site is reported to serve, whatever size it is asked for:
 * https://github.com/eshaham/israeli-bank-scrapers/pull/1191
 */
const SMALLEST_KNOWN_PAGE = 150;

/** A reported page size below this is not believed: it could be the number of rows in the answer. */
const SMALLEST_BELIEVABLE_PAGE = 50;

/** How much is asked for at once. A routine run, of the last three months, stays one request. */
const WINDOW_MONTHS = 3;

/** Backstop on the requests for one statement, for a bank that ignores the dates it is asked for. */
export const ILS_MAX_REQUESTS = 200;

/** Local calendar days, both ends included. */
export type DayRange = { fromDate: Date; toDate: Date };

type Row = Record<string, unknown>;

/** The parts of an answer that the reading goes by, before any schema has vouched for them. */
export type RawIlsStatement = {
  numItemsPerPage?: unknown;
  retrievalTransactionData?: Row | null;
  transactions?: unknown;
};

const rowsOf = (statement: RawIlsStatement | null): Row[] =>
  Array.isArray(statement?.transactions) ? statement.transactions : [];

/** A day the way the bank writes it in a row: `20261231`. */
const toBankDay = (date: Date): number => Number(format(date, 'yyyyMMdd'));
const dayOf = (row: Row): number => Number(row['eventDate']) || 0;

/** A row the bank has booked. The others are pending, and may come with any window. */
const isBooked = (row: Row): boolean =>
  row['transactionType'] !== 'TODAY' && row['transactionType'] !== 'FUTURE';

/**
 * What tells a row from the others of its account: the day and the serial number, as in the
 * server's unique key. A pending row has no serial number yet, so it goes by what it says.
 */
function rowKey(row: Row): string {
  const { eventDate, serialNumber, eventAmount, referenceNumber, activityDescription } = row;
  return JSON.stringify(
    serialNumber
      ? [eventDate, serialNumber]
      : [eventDate, null, eventAmount, referenceNumber, activityDescription],
  );
}

/**
 * How many rows make a full page: the size the answer reports. An answer that reports none, or one
 * that cannot be the size of the page asked for, is held to the smallest page known. That can cost
 * a few requests too many, never a row.
 */
function pageSizeOf(statement: RawIlsStatement | null): number {
  const reported = Number(statement?.numItemsPerPage);
  return reported >= SMALLEST_BELIEVABLE_PAGE && reported <= ILS_PAGE_SIZE
    ? reported
    : SMALLEST_KNOWN_PAGE;
}

/**
 * The first day the bank says it serves (`retrievalMinDate`), when the answer can be taken for
 * that. The meaning is only known from the name, so a day that may just repeat the question (the
 * start of the window) or the answer (its oldest row) does not count.
 */
function firstServedDay(
  statement: RawIlsStatement | null,
  window: DayRange,
  today: Date,
): Date | undefined {
  const reported = Number(statement?.retrievalTransactionData?.['retrievalMinDate']);
  const oldestRow = Math.min(...rowsOf(statement).map(dayOf));
  if (reported === toBankDay(window.fromDate) || reported === oldestRow) return undefined;
  const day = parse(String(reported), 'yyyyMMdd', new Date(0));
  return isValid(day) && day <= today ? day : undefined;
}

/** Why an answer does not say what happened in its window, or undefined when it does. */
function problemWith(statement: RawIlsStatement, window: DayRange): string | undefined {
  if (!Array.isArray(statement.transactions)) return 'the bank sent no list of transactions';
  const [from, to] = [toBankDay(window.fromDate), toBankDay(window.toDate)];
  const days = rowsOf(statement).filter(isBooked).map(dayOf);
  return days.length > 0 && !days.some(day => day >= from && day <= to)
    ? 'the bank answered with other dates'
    : undefined;
}

/** Days that were not read, or not in full, and why. */
type Gap = DayRange & { note: string };

/**
 * Adds a gap. Gaps come newest first: one that goes on from the last, for the same reason, joins
 * it. Returns whether it did.
 */
function addGap(gaps: Gap[], gap: Gap): boolean {
  const last = gaps.at(-1);
  if (last?.note === gap.note && differenceInCalendarDays(last.fromDate, gap.toDate) <= 1) {
    last.fromDate = gap.fromDate;
    return true;
  }
  gaps.push({ ...gap });
  return false;
}

/**
 * The gaps, with the days before the first one the bank says it serves as one gap of their own.
 * Unless rows came from those days all the same: then what the bank reported is something else.
 */
function withUnservedDays(gaps: Gap[], range: DayRange, servedFrom: Date, rows: Row[]): Gap[] {
  const fromDate = startOfDay(range.fromDate);
  const limit = toBankDay(servedFrom);
  if (fromDate >= servedFrom || rows.some(row => isBooked(row) && dayOf(row) < limit)) return gaps;
  return [
    ...gaps
      .filter(gap => gap.toDate >= servedFrom)
      .map(gap => ({ ...gap, fromDate: max([gap.fromDate, servedFrom]) })),
    {
      fromDate,
      toDate: addDays(servedFrom, -1),
      note: `not read: the bank says it serves this statement from ${isoDay(servedFrom)} on`,
    },
  ];
}

const isoDay = (date: Date): string => format(date, 'yyyy-MM-dd');

const describeGap = ({ fromDate, toDate, note }: Gap): string =>
  `${isoDay(fromDate)}${isSameDay(fromDate, toDate) ? '' : ` to ${isoDay(toDate)}`} ${note}`;

/** The windows of a range, newest first. No day is in two of them. */
export function ilsWindows(range: DayRange): DayRange[] {
  const first = startOfDay(range.fromDate);
  const windows: DayRange[] = [];
  let toDate = startOfDay(range.toDate);
  while (toDate >= first) {
    const fromDate = max([first, subMonths(toDate, WINDOW_MONTHS)]);
    windows.push({ fromDate, toDate });
    toDate = addDays(fromDate, -1);
  }
  return windows;
}

export type IlsStatementRead<TStatement> = {
  /** Null when the bank had no content for any window. */
  statement: TStatement | null;
  /** The days that were not read, or not in full, and why. Not set when every day was read. */
  truncated?: string;
};

/**
 * Reads the statement of `range`: every row once, newest day first, in the newest answer that had
 * content. A range that fits in one answer is returned as the bank sent it.
 *
 * The first request tells whether the statement can be read at all, so its failure is thrown. A
 * later window that fails costs only its own days: they are named in `truncated`, and the rest is
 * kept. Two in a row that fail the same way end the reading, for the older ones would too.
 */
export async function fetchIlsStatement<TStatement extends RawIlsStatement>({
  range,
  fetchWindow,
  isFatal = () => false,
  today = new Date(),
  maxRequests = ILS_MAX_REQUESTS,
}: {
  range: DayRange;
  /** Reads one window: null when the bank has no content for it. Rejects when it is unreadable. */
  fetchWindow: (window: DayRange) => Promise<TStatement | null>;
  /** Whether no later request can work after this error, as when the browser is gone. */
  isFatal?: (error: unknown) => boolean;
  today?: Date;
  maxRequests?: number;
}): Promise<IlsStatementRead<TStatement>> {
  const windows = ilsWindows({ ...range, toDate: min([range.toDate, today]) });
  // The windows still to read, the newest last
  const pending = windows.toReversed();
  const gaps: Gap[] = [];
  const rows: Row[] = [];
  const seen = new Set<string>();
  let newest: TStatement | null = null;
  let answers = 0;
  let requests = 0;
  let servedFrom: Date | undefined;

  /** Ends the reading: `toDate` and every day before it stay unread. */
  const stopAt = (toDate: Date, note: string) => {
    addGap(gaps, { fromDate: startOfDay(range.fromDate), toDate, note });
    pending.length = 0;
  };

  const addFailure = (window: DayRange, reason: string) => {
    const note = `not read in full: ${reason}`;
    if (addGap(gaps, { ...window, note })) stopAt(window.toDate, note);
  };

  while (pending.length > 0) {
    let window = pending.pop()!;
    if (requests === maxRequests) {
      stopAt(window.toDate, `not read in full: stopped after ${maxRequests} requests`);
      break;
    }
    if (servedFrom && window.fromDate < servedFrom && servedFrom <= window.toDate) {
      // Days the bank does not serve may cost the whole answer, so they are asked for apart
      pending.push({ fromDate: window.fromDate, toDate: addDays(servedFrom, -1) });
      window = { fromDate: servedFrom, toDate: window.toDate };
    }

    requests += 1;
    let answer: TStatement | null;
    try {
      answer = await fetchWindow(window);
    } catch (error) {
      if (requests === 1 || isFatal(error)) throw error;
      // The first line: Playwright adds a stack trace to an error of the page
      const [reason] = (error instanceof Error ? error.message : String(error)).split('\n');
      addFailure(window, reason!);
      continue;
    }
    if (!answer) continue;

    newest ??= answer;
    answers += 1;
    servedFrom ??= firstServedDay(answer, window, today);
    const answered = rowsOf(answer);
    // Only a row that an earlier answer had is left out: one answer is never thinned
    rows.push(...answered.filter(row => !seen.has(rowKey(row))));
    for (const row of answered) seen.add(rowKey(row));

    const problem = requests > 1 ? problemWith(answer, window) : undefined;
    if (problem) {
      addFailure(window, problem);
      continue;
    }
    if (answered.length < pageSizeOf(answer)) continue;
    const days = differenceInCalendarDays(window.toDate, window.fromDate);
    if (days > 0) {
      const middle = addDays(window.fromDate, Math.floor(days / 2));
      pending.push(
        { fromDate: window.fromDate, toDate: middle },
        { fromDate: addDays(middle, 1), toDate: window.toDate },
      );
    } else {
      addGap(gaps, {
        ...window,
        note: 'may be missing transactions: a single day came back as a full page',
      });
    }
  }

  // One window up to today is a routine run, and a first day that recent is when the account was
  // opened: nothing is missing
  const isRoutine = windows.length === 1 && isSameDay(windows[0]!.toDate, today);
  const statement =
    newest && answers > 1
      ? { ...newest, transactions: rows.toSorted((a, b) => dayOf(b) - dayOf(a)) }
      : newest;
  const truncated = (
    servedFrom && !isRoutine ? withUnservedDays(gaps, range, servedFrom, rows) : gaps
  )
    .map(describeGap)
    .join('; ');
  return { statement, ...(truncated && { truncated }) };
}
