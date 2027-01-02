/**
 * Brings rows as they arrive (typed by a person or an agent, or read off a page) to the rows a
 * snapshot stores: trimmed, rounded to agorot, with the meaning of each movement worked out.
 *
 * What is wrong with the rows themselves (they do not add up, a form of another view) is not
 * refused here: the draft is stored and its check says so, so that a person can correct it.
 * Only what cannot be stored at all is refused.
 */
import { GraphQLError } from 'graphql';
import { meaningOfEventCode } from './event-codes.helper.js';
import {
  AUTHORITY_EVENT_MEANINGS,
  round2,
  type AuthorityEventMeaning,
  type AuthorityFilingVersion,
  type SnapshotRows,
} from './rows.helper.js';
import {
  getAuthorityView,
  isAuthorityViewKey,
  type AuthorityAccountKind,
  type AuthorityViewDefinition,
} from './views.helper.js';

type Maybe<T> = T | null | undefined;

export interface LooseRows {
  asOfDate: string;
  printedBalance?: Maybe<number>;
  printedOpeningBalance?: Maybe<number>;
  balanceLines?: Maybe<
    ReadonlyArray<{
      taxYear?: Maybe<number>;
      topicCode?: Maybe<string>;
      topicLabel?: Maybe<string>;
      charge?: Maybe<number>;
      interestAndLinkage?: Maybe<number>;
      fines?: Maybe<number>;
      reliefs?: Maybe<number>;
      payments?: Maybe<number>;
      balance: number;
    }>
  >;
  events?: Maybe<
    ReadonlyArray<{
      valueDate?: Maybe<string>;
      registrationDate?: Maybe<string>;
      period?: Maybe<string>;
      taxYear?: Maybe<number>;
      topicCode?: Maybe<string>;
      topicLabel?: Maybe<string>;
      eventCode?: Maybe<string>;
      eventLabel?: Maybe<string>;
      meaning?: Maybe<string>;
      amount: number;
      reference?: Maybe<string>;
    }>
  >;
  filings?: Maybe<
    ReadonlyArray<{
      form: string;
      periodFrom?: Maybe<string>;
      periodTo?: Maybe<string>;
      taxYear?: Maybe<number>;
      required?: Maybe<boolean>;
      filed?: Maybe<boolean>;
      transmittedAt?: Maybe<string>;
      filedAt?: Maybe<string>;
      version?: Maybe<string>;
      assessmentType?: Maybe<string>;
      daysLate?: Maybe<number>;
      figures?: Maybe<ReadonlyArray<{ name: string; value: number }>>;
      amountDue?: Maybe<number>;
      reference?: Maybe<string>;
    }>
  >;
  notices?: Maybe<
    ReadonlyArray<{
      noticeType: string;
      period?: Maybe<string>;
      taxYear?: Maybe<number>;
      amount?: Maybe<number>;
      state?: Maybe<string>;
      issuedAt?: Maybe<string>;
      dueAt?: Maybe<string>;
      reference?: Maybe<string>;
    }>
  >;
  facts?: Maybe<ReadonlyArray<{ key: string; value: string; validFrom?: Maybe<string> }>>;
}

/** More rows than any export holds; a request past it is a mistake. */
export const MAX_ROWS_PER_SNAPSHOT = 5000;

const FILING_VERSIONS: readonly AuthorityFilingVersion[] = [
  'ORIGINAL',
  'AMENDED',
  'SET_BY_AUTHORITY',
];

const text = (value: Maybe<string>): string | null => value?.trim() || null;
const amount = (value: Maybe<number>): number | null =>
  value == null || !Number.isFinite(value) ? null : round2(value);
const whole = (value: Maybe<number>): number | null =>
  value == null || !Number.isFinite(value) ? null : Math.trunc(value);

function refuse(message: string): never {
  throw new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });
}

/** The view a snapshot is loaded under. Refuses a view that is not of this kind of file. */
export function viewForLoading(
  accountKind: AuthorityAccountKind,
  viewKey: string,
): AuthorityViewDefinition {
  if (!isAuthorityViewKey(viewKey)) {
    refuse(`There is no view named "${viewKey}". The query authorityViews lists the views.`);
  }
  const view = getAuthorityView(viewKey);
  if (view.accountKind !== accountKind) {
    refuse(
      `The view ${view.key} belongs to the ${view.accountKind} file, not to the ${accountKind} file.`,
    );
  }
  return view;
}

function meaningOf(
  accountKind: AuthorityAccountKind,
  eventCode: string | null,
  given: Maybe<string>,
): AuthorityEventMeaning {
  const stated = given?.trim().toUpperCase();
  if (stated && (AUTHORITY_EVENT_MEANINGS as readonly string[]).includes(stated)) {
    return stated as AuthorityEventMeaning;
  }
  return meaningOfEventCode(accountKind, eventCode) ?? 'OTHER';
}

export function normalizeRows(accountKind: AuthorityAccountKind, loose: LooseRows): SnapshotRows {
  const count =
    (loose.balanceLines?.length ?? 0) +
    (loose.events?.length ?? 0) +
    (loose.filings?.length ?? 0) +
    (loose.notices?.length ?? 0) +
    (loose.facts?.length ?? 0);
  if (count > MAX_ROWS_PER_SNAPSHOT) {
    refuse(
      `A snapshot holds up to ${MAX_ROWS_PER_SNAPSHOT} rows and this one has ${count}. Load it as several snapshots, one per year.`,
    );
  }

  const printedBalance = amount(loose.printedBalance);
  const printedOpeningBalance = amount(loose.printedOpeningBalance);

  return {
    asOfDate: loose.asOfDate,
    printedTotals:
      printedBalance == null && printedOpeningBalance == null
        ? null
        : { balance: printedBalance, openingBalance: printedOpeningBalance },
    balanceLines: (loose.balanceLines ?? []).map(line => ({
      taxYear: whole(line.taxYear),
      topicCode: text(line.topicCode),
      topicLabel: text(line.topicLabel),
      charge: amount(line.charge),
      interestAndLinkage: amount(line.interestAndLinkage),
      fines: amount(line.fines),
      reliefs: amount(line.reliefs),
      payments: amount(line.payments),
      balance: round2(line.balance),
    })),
    events: (loose.events ?? []).map(event => {
      const eventCode = text(event.eventCode);
      return {
        registrationDate: text(event.registrationDate),
        valueDate: text(event.valueDate),
        period: text(event.period),
        taxYear: whole(event.taxYear),
        topicCode: text(event.topicCode),
        topicLabel: text(event.topicLabel),
        eventCode,
        eventLabel: text(event.eventLabel),
        meaning: meaningOf(accountKind, eventCode, event.meaning),
        amount: round2(event.amount),
        reference: text(event.reference),
        details: null,
      };
    }),
    filings: (loose.filings ?? []).map(filing => {
      const version = filing.version?.trim().toUpperCase();
      const figures: Record<string, number> = {};
      for (const figure of filing.figures ?? []) {
        const name = figure.name.trim();
        if (name && Number.isFinite(figure.value)) figures[name] = round2(figure.value);
      }
      return {
        form: filing.form.trim().toUpperCase(),
        periodFrom: text(filing.periodFrom),
        periodTo: text(filing.periodTo),
        taxYear: whole(filing.taxYear),
        required: filing.required ?? null,
        filed: filing.filed ?? null,
        transmittedAt: text(filing.transmittedAt),
        filedAt: text(filing.filedAt),
        version: (FILING_VERSIONS as readonly string[]).includes(version ?? '')
          ? (version as AuthorityFilingVersion)
          : 'ORIGINAL',
        assessmentType: text(filing.assessmentType),
        daysLate: whole(filing.daysLate),
        figures,
        amountDue: amount(filing.amountDue),
        reference: text(filing.reference),
      };
    }),
    notices: (loose.notices ?? []).map(notice => ({
      noticeType: notice.noticeType.trim(),
      period: text(notice.period),
      taxYear: whole(notice.taxYear),
      amount: amount(notice.amount),
      state: text(notice.state),
      issuedAt: text(notice.issuedAt),
      dueAt: text(notice.dueAt),
      reference: text(notice.reference),
      details: null,
    })),
    facts: (loose.facts ?? [])
      .map(fact => ({
        key: fact.key.trim().toLowerCase().replace(/\s+/g, '_'),
        value: fact.value.trim(),
        validFrom: text(fact.validFrom),
      }))
      .filter(fact => fact.key && fact.value),
  };
}
