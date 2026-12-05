import type { QueryCreator, Selectable } from 'kysely';
import type {
  AccounterSchemaCharges,
  AccounterSchemaCurrency,
  AccounterSchemaDocumentType,
} from '../../../shared/kysely/__generated__/database.js';
import { lit, pgArray, type DB } from '../../../shared/kysely/index.js';

/**
 * Per-charge aggregates over a charge's transactions, documents, counterparties, tags and ledger
 * records. Each is the body of a CTE that reads the charges in scope from a `filtered_charges`
 * CTE, which both the charges list (`getChargesByFilters`) and `getSimilarCharges` define first.
 */

export type ChargeRow = Selectable<AccounterSchemaCharges>;

/** A query creator that can read the `filtered_charges` CTE. */
export type ScopedCharges = QueryCreator<DB & { filtered_charges: ChargeRow }>;

type DocumentType = AccounterSchemaDocumentType;

const ACCOUNTING_DOCUMENTS: DocumentType[] = [
  'INVOICE',
  'INVOICE_RECEIPT',
  'RECEIPT',
  'CREDIT_INVOICE',
];
const INVOICES: DocumentType[] = ['INVOICE', 'INVOICE_RECEIPT', 'CREDIT_INVOICE'];
const RECEIPTS: DocumentType[] = ['RECEIPT', 'INVOICE_RECEIPT'];

export function transactionsByCharge(db: ScopedCharges) {
  return db
    .selectFrom('accounter_schema.transactions as t')
    .innerJoin('filtered_charges as fc', 'fc.id', 't.charge_id')
    .select(eb => {
      const debitDate = eb.fn.coalesce('t.debit_date_override', 't.debit_date');
      // A timestamp and a date: Postgres resolves the COALESCE to a timestamp.
      const debitTimestamp = eb.fn.coalesce('t.debit_timestamp', 't.debit_date');
      const notFee = eb('t.is_fee', 'is not', true);
      const amount = () => eb.fn.sum<string>('t.amount');
      const currencies = () =>
        eb.fn.agg<AccounterSchemaCurrency[]>('array_agg', ['t.currency']).distinct();
      return [
        't.charge_id',
        eb.fn.min('t.event_date').as('min_event_date'),
        eb.fn.max('t.event_date').as('max_event_date'),
        eb.fn.min(debitDate).as('min_debit_date'),
        eb.fn.max(debitDate).as('max_debit_date'),
        eb.fn.min<Date>(debitTimestamp).as('min_debit_timestamp'),
        eb.fn.max<Date>(debitTimestamp).as('max_debit_timestamp'),
        eb.fn.coalesce(amount().filterWhere(notFee), amount()).as('fee_excluded_event_amount'),
        eb.fn
          .coalesce(currencies().filterWhere(notFee), currencies())
          .as('fee_excluded_currency_array'),
        amount().as('event_amount'),
        eb.fn.countAll<string>().as('transactions_count'),
        eb(
          eb.fn
            .countAll()
            .filterWhere(eb.or([eb('t.business_id', 'is', null), eb(debitDate, 'is', null)])),
          '>',
          lit(0),
        )
          .$castTo<boolean>()
          .as('invalid_transactions'),
        eb(eb.fn.countAll().filterWhere('t.business_id', 'is', null), '>', lit(0))
          .$castTo<boolean>()
          .as('missing_counterparty_transactions'),
        currencies().as('currency_array'),
        eb.fn.agg<string[]>('array_agg', ['t.account_id']).distinct().as('account_array'),
      ];
    })
    .groupBy('t.charge_id');
}

export function documentsByCharge(db: ScopedCharges) {
  return (
    db
      .selectFrom('accounter_schema.documents as d')
      .innerJoin('filtered_charges as fc', 'fc.id', 'd.charge_id')
      // The counterparty is whichever side of the document is not the owner. Written as an
      // equality (not "creditor = owner AND debtor = business OR ...") so Postgres can use a
      // hash/index join instead of a nested loop over every (document, business) pair.
      .leftJoin('accounter_schema.businesses as counterparty', join =>
        join.on(eb =>
          eb(
            'counterparty.id',
            '=',
            eb
              .case()
              .when('d.creditor_id', '=', eb.ref('fc.owner_id'))
              .then(eb.ref('d.debtor_id'))
              .when('d.debtor_id', '=', eb.ref('fc.owner_id'))
              .then(eb.ref('d.creditor_id'))
              .end(),
          ),
        ),
      )
      .leftJoin('accounter_schema.documents_issued as doc_issued', 'doc_issued.id', 'd.id')
      .select(eb => {
        const isType = (types: DocumentType[]) =>
          eb(
            'd.type',
            'in',
            types.map(type => lit(type)),
          );
        const settlesWithReceipt = eb('counterparty.can_settle_with_receipt', '=', eb.lit(true));
        const isReceiptToSettle = eb.and([settlesWithReceipt, isType(RECEIPTS)]);
        // +1 when the owner is the creditor (income), -1 otherwise
        const creditorSign = eb.cast<number>(
          eb
            .case()
            .when('d.creditor_id', '=', eb.ref('fc.owner_id'))
            .then(eb.lit(1))
            .else(eb.lit(-1))
            .end(),
          'double precision',
        );
        // -1 when the owner is the debtor (expense), +1 otherwise
        const debtorSign = eb.cast<number>(
          eb
            .case()
            .when('d.debtor_id', '=', eb.ref('fc.owner_id'))
            .then(eb.lit(-1))
            .else(eb.lit(1))
            .end(),
          'double precision',
        );
        const signedTotal = (sign: typeof creditorSign) =>
          eb.fn.sum<number>(eb('d.total_amount', '*', sign));
        const signedVat = (sign: typeof creditorSign) =>
          eb.fn.sum<number>(eb('d.vat_amount', '*', sign));
        const currencies = () =>
          eb.fn.agg<AccounterSchemaCurrency[]>('array_agg', ['d.currency_code']);
        const exists = (filter: ReturnType<typeof isType>) =>
          eb(eb.fn.countAll().filterWhere(filter), '>', lit(0)).$castTo<boolean>();

        return [
          'd.charge_id',
          eb.fn.min('d.date').filterWhere(isType(ACCOUNTING_DOCUMENTS)).as('min_event_date'),
          eb.fn.min('d.date').as('min_any_event_date'),
          eb.fn.max('d.date').filterWhere(isType(ACCOUNTING_DOCUMENTS)).as('max_event_date'),
          eb.fn.max('d.date').as('max_any_event_date'),
          signedTotal(creditorSign).filterWhere(isReceiptToSettle).as('receipt_event_amount'),
          signedTotal(creditorSign).filterWhere(isType(INVOICES)).as('invoice_event_amount'),
          signedVat(creditorSign).filterWhere(isReceiptToSettle).as('receipt_vat_amount'),
          signedVat(creditorSign).filterWhere(isType(INVOICES)).as('invoice_vat_amount'),
          eb.fn.countAll<string>().filterWhere(isType(INVOICES)).as('invoices_count'),
          eb.fn.countAll<string>().filterWhere(isType(RECEIPTS)).as('receipts_count'),
          eb.fn.countAll<string>().as('documents_count'),
          exists(
            eb.or([
              eb.and([
                isType(ACCOUNTING_DOCUMENTS),
                eb.or([
                  eb('d.debtor_id', 'is', null),
                  eb('d.creditor_id', 'is', null),
                  eb('d.date', 'is', null),
                  eb('d.serial_number', 'is', null),
                  eb('d.vat_amount', 'is', null),
                  eb('d.total_amount', 'is', null),
                  eb('d.charge_id', 'is', null),
                  eb('d.currency_code', 'is', null),
                ]),
              ]),
              eb('d.type', '=', lit('UNPROCESSED')),
            ]),
          ).as('invalid_documents'),
          exists(
            eb.and([
              isType(ACCOUNTING_DOCUMENTS),
              eb.or([eb('d.creditor_id', 'is', null), eb('d.debtor_id', 'is', null)]),
            ]),
          ).as('missing_counterparty_documents'),
          currencies()
            .filterWhere(eb.or([isReceiptToSettle, isType(INVOICES)]))
            .as('currency_array'),
          signedTotal(debtorSign).filterWhere(isType(INVOICES)).as('js_invoice_event_amount'),
          signedTotal(debtorSign).filterWhere(isType(RECEIPTS)).as('js_receipt_event_amount'),
          signedTotal(debtorSign)
            .filterWhere('d.type', '=', lit('PROFORMA'))
            .as('js_proforma_event_amount'),
          signedVat(debtorSign).filterWhere(isType(INVOICES)).as('js_invoice_vat_amount'),
          signedVat(debtorSign).filterWhere(isType(RECEIPTS)).as('js_receipt_vat_amount'),
          currencies()
            .distinct()
            .filterWhere(
              eb.and([eb('d.currency_code', 'is not', null), isType(ACCOUNTING_DOCUMENTS)]),
            )
            .as('js_accountancy_currency_array'),
          currencies()
            .distinct()
            .filterWhere(
              eb.and([eb('d.currency_code', 'is not', null), eb('d.type', '=', lit('PROFORMA'))]),
            )
            .as('js_proforma_currency_array'),
          eb.fn
            .coalesce(
              eb.fn.agg<boolean>('bool_or', [eb('doc_issued.status', '=', lit('OPEN'))]),
              eb.lit(false),
            )
            .as('open_docs_flag'),
        ];
      })
      .groupBy('d.charge_id')
  );
}

/**
 * Every (charge, business) pair a charge's transactions, documents, ledger records and (when
 * asked) misc expenses name. `is_fee` marks the ones that cannot be the charge's main
 * counterparty: fee transactions, ledger entities and misc-expense parties.
 */
function chargeBusinessLinks(db: ScopedCharges, includeMiscExpenses: boolean) {
  const fromDocuments = (side: 'd.creditor_id' | 'd.debtor_id') =>
    db
      .selectFrom('accounter_schema.documents as d')
      .innerJoin('filtered_charges as fc', 'fc.id', 'd.charge_id')
      .select(eb => [
        eb.ref('d.charge_id').$notNull().as('charge_id'),
        eb.ref(side).$notNull().as('business_id'),
        eb.lit(false).as('is_fee'),
      ])
      .where(side, 'is not', null);
  const fromLedger = (
    side: 'lr.credit_entity1' | 'lr.credit_entity2' | 'lr.debit_entity1' | 'lr.debit_entity2',
  ) =>
    db
      .selectFrom('accounter_schema.ledger_records as lr')
      .innerJoin('filtered_charges as fc', 'fc.id', 'lr.charge_id')
      .select(eb => [
        'lr.charge_id',
        eb.ref(side).$notNull().as('business_id'),
        eb.lit(true).as('is_fee'),
      ])
      .where(side, 'is not', null);
  const fromMiscExpenses = (side: 'me.creditor_id' | 'me.debtor_id') =>
    db
      .selectFrom('accounter_schema.misc_expenses as me')
      .innerJoin('filtered_charges as fc', 'fc.id', 'me.charge_id')
      .select(eb => ['me.charge_id', eb.ref(side).as('business_id'), eb.lit(true).as('is_fee')])
      .where(side, 'is not', null);

  return db
    .selectFrom('accounter_schema.transactions as t')
    .innerJoin('filtered_charges as fc', 'fc.id', 't.charge_id')
    .select(eb => ['t.charge_id', eb.ref('t.business_id').$notNull().as('business_id'), 't.is_fee'])
    .where('t.business_id', 'is not', null)
    .union(fromDocuments('d.creditor_id'))
    .union(fromDocuments('d.debtor_id'))
    .union(fromLedger('lr.credit_entity1'))
    .union(fromLedger('lr.credit_entity2'))
    .union(fromLedger('lr.debit_entity1'))
    .union(fromLedger('lr.debit_entity2'))
    .$if(includeMiscExpenses, q =>
      q.union(fromMiscExpenses('me.creditor_id')).union(fromMiscExpenses('me.debtor_id')),
    );
}

/**
 * The businesses a charge involves, without its owner: `business_array` all of them,
 * `filtered_business_array` those that can be its main counterparty.
 */
export function businessesByCharge(
  db: ScopedCharges,
  { includeMiscExpenses }: { includeMiscExpenses: boolean },
) {
  const perCharge = db
    .selectFrom(chargeBusinessLinks(db, includeMiscExpenses).as('b'))
    .select(eb => [
      'b.charge_id',
      eb.fn.agg<string[]>('array_agg', ['b.business_id']).distinct().as('business_array'),
      eb
        .fn<string[]>('array_remove', [
          eb.fn
            .agg<string[]>('array_agg', [
              eb
                .case()
                .when(eb.ref('b.is_fee'))
                .then(eb.cast(eb.lit(null), 'uuid'))
                .else(eb.ref('b.business_id'))
                .end(),
            ])
            .distinct(),
          eb.cast(eb.lit(null), 'uuid'),
        ])
        .as('filtered_business_array'),
    ])
    .groupBy('b.charge_id');

  return db
    .selectFrom(perCharge.as('base'))
    .innerJoin('filtered_charges as fc', 'fc.id', 'base.charge_id')
    .select(eb => [
      'base.charge_id',
      eb.fn<string[]>('array_remove', ['base.business_array', 'fc.owner_id']).as('business_array'),
      eb
        .fn<string[]>('array_remove', ['base.filtered_business_array', 'fc.owner_id'])
        .as('filtered_business_array'),
    ]);
}

export function tagsByCharge(db: ScopedCharges) {
  return db
    .selectFrom('accounter_schema.charge_tags as ct')
    .innerJoin('filtered_charges as fc', 'fc.id', 'ct.charge_id')
    .select(eb => [
      'ct.charge_id',
      eb.fn.agg<string[]>('array_agg', ['ct.tag_id']).as('tags_array'),
    ])
    .groupBy('ct.charge_id');
}

export function ledgerByCharge(db: ScopedCharges) {
  const entitiesPerRecord = db
    .selectFrom('accounter_schema.ledger_records as lr')
    .innerJoin('filtered_charges as fc', 'fc.id', 'lr.charge_id')
    .select(eb => [
      'lr.charge_id',
      'lr.id',
      'lr.value_date',
      'lr.invoice_date',
      eb
        .fn<string | null>('unnest', [
          pgArray([
            eb.ref('lr.credit_entity1'),
            eb.ref('lr.credit_entity2'),
            eb.ref('lr.debit_entity1'),
            eb.ref('lr.debit_entity2'),
          ]),
        ])
        .as('financial_entity'),
    ]);

  return db
    .selectFrom(entitiesPerRecord.as('x'))
    .select(eb => [
      eb.fn.count<string>('x.id').distinct().as('ledger_count'),
      eb
        .fn<string[]>('array_remove', [
          eb.fn.agg<string[]>('array_agg', ['x.financial_entity']).distinct(),
          eb.cast(eb.lit(null), 'uuid'),
        ])
        .as('ledger_financial_entities'),
      eb.fn.min('x.value_date').as('min_value_date'),
      eb.fn.max('x.value_date').as('max_value_date'),
      eb.fn.min('x.invoice_date').as('min_invoice_date'),
      eb.fn.max('x.invoice_date').as('max_invoice_date'),
      'x.charge_id',
    ])
    .groupBy('x.charge_id');
}
