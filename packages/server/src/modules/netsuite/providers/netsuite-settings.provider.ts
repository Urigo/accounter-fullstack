import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteEmptyNetSuiteExpenseMappingsQuery,
  IGetNetSuiteExpenseMappingsQuery,
  IGetNetSuiteExpenseMappingsResult,
  IGetNetSuiteGroupCompaniesQuery,
  IGetNetSuiteGroupCompaniesResult,
  IGetNetSuiteRecordsQuery,
  IGetNetSuiteRecordsResult,
  IGetNetSuiteSettingsQuery,
  IGetNetSuiteSettingsResult,
  IReplaceNetSuiteRecordsQuery,
  ISetNetSuiteListsRefreshedQuery,
  IUpsertNetSuiteExpenseMappingQuery,
  IUpsertNetSuiteGroupCompanyQuery,
  IUpsertNetSuiteSettingsParams,
  IUpsertNetSuiteSettingsQuery,
} from '../types.js';

const getNetSuiteSettings = sql<IGetNetSuiteSettingsQuery>`
  SELECT *
  FROM accounter_schema.netsuite_settings
  WHERE owner_id = $ownerId!;`;

const upsertNetSuiteSettings = sql<IUpsertNetSuiteSettingsQuery>`
  INSERT INTO accounter_schema.netsuite_settings (
    owner_id, expense_target, subsidiary_id, employee_payable_account_id, expense_report_form_id,
    journal_form_id, payment_form_id, trip_tax_code_id, local_tax_code_id, approve_on_send,
    due_rule, due_value, pay_in, rate_markup, excess_account_id, payment_account_id,
    vendor_payable_account_id, masav_institution_code, masav_sender_code, masav_text_encoding
  )
  VALUES (
    $ownerId!, $expenseTarget!, $subsidiaryId, $employeePayableAccountId, $expenseReportFormId,
    $journalFormId, $paymentFormId, $tripTaxCodeId, $localTaxCodeId, $approveOnSend!,
    $dueRule!, $dueValue, $payIn!, $rateMarkup!, $excessAccountId, $paymentAccountId,
    $vendorPayableAccountId, $masavInstitutionCode, $masavSenderCode, $masavTextEncoding!
  )
  ON CONFLICT (owner_id) DO UPDATE
  SET expense_target = EXCLUDED.expense_target,
    subsidiary_id = EXCLUDED.subsidiary_id,
    employee_payable_account_id = EXCLUDED.employee_payable_account_id,
    expense_report_form_id = EXCLUDED.expense_report_form_id,
    journal_form_id = EXCLUDED.journal_form_id,
    payment_form_id = EXCLUDED.payment_form_id,
    trip_tax_code_id = EXCLUDED.trip_tax_code_id,
    local_tax_code_id = EXCLUDED.local_tax_code_id,
    approve_on_send = EXCLUDED.approve_on_send,
    due_rule = EXCLUDED.due_rule,
    due_value = EXCLUDED.due_value,
    pay_in = EXCLUDED.pay_in,
    rate_markup = EXCLUDED.rate_markup,
    excess_account_id = EXCLUDED.excess_account_id,
    payment_account_id = EXCLUDED.payment_account_id,
    vendor_payable_account_id = EXCLUDED.vendor_payable_account_id,
    masav_institution_code = EXCLUDED.masav_institution_code,
    masav_sender_code = EXCLUDED.masav_sender_code,
    masav_text_encoding = EXCLUDED.masav_text_encoding
  RETURNING *;`;

const setNetSuiteListsRefreshed = sql<ISetNetSuiteListsRefreshedQuery>`
  INSERT INTO accounter_schema.netsuite_settings (owner_id, lists_refreshed_at)
  VALUES ($ownerId!, now())
  ON CONFLICT (owner_id) DO UPDATE
  SET lists_refreshed_at = now()
  RETURNING owner_id;`;

const getNetSuiteRecords = sql<IGetNetSuiteRecordsQuery>`
  SELECT *
  FROM accounter_schema.netsuite_records
  WHERE owner_id = $ownerId!
    AND netsuite_account_id = $netsuiteAccountId!
    AND kind IN $$kinds!
  ORDER BY kind, number NULLS LAST, name;`;

// The list as one JSON value: a chart of accounts can have more rows than a query has parameters.
const replaceNetSuiteRecords = sql<IReplaceNetSuiteRecordsQuery>`
  WITH incoming AS (
    SELECT *
    FROM jsonb_to_recordset($records!::JSONB) AS record (
      id TEXT, number TEXT, name TEXT, details JSONB, "isInactive" BOOLEAN
    )
  ),
  removed AS (
    DELETE FROM accounter_schema.netsuite_records existing
    WHERE existing.owner_id = $ownerId!
      AND existing.netsuite_account_id = $netsuiteAccountId!
      AND existing.kind = $kind!
      AND NOT EXISTS (SELECT 1 FROM incoming WHERE incoming.id = existing.netsuite_id)
  )
  INSERT INTO accounter_schema.netsuite_records (
    owner_id, netsuite_account_id, kind, netsuite_id, number, name, details, is_inactive
  )
  SELECT $ownerId!, $netsuiteAccountId!, $kind!, incoming.id, incoming.number, incoming.name,
    incoming.details, incoming."isInactive"
  FROM incoming
  ON CONFLICT (owner_id, netsuite_account_id, kind, netsuite_id) DO UPDATE
  SET number = EXCLUDED.number,
    name = EXCLUDED.name,
    details = EXCLUDED.details,
    is_inactive = EXCLUDED.is_inactive,
    refreshed_at = now()
  RETURNING netsuite_id;`;

const getNetSuiteExpenseMappings = sql<IGetNetSuiteExpenseMappingsQuery>`
  SELECT *
  FROM accounter_schema.netsuite_expense_mappings
  WHERE owner_id = $ownerId!
    AND netsuite_account_id = $netsuiteAccountId!;`;

// A field without a value keeps the one it has, unless it is among those to clear. Two choices for the
// same type, made one right after the other, are then both there.
const upsertNetSuiteExpenseMapping = sql<IUpsertNetSuiteExpenseMappingQuery>`
  INSERT INTO accounter_schema.netsuite_expense_mappings AS mapping (
    type_id, netsuite_account_id, owner_id, category_id, account_id, trip_tax_code_id,
    local_tax_code_id
  )
  VALUES (
    $typeId!, $netsuiteAccountId!, $ownerId!, $categoryId, $accountId, $tripTaxCodeId,
    $localTaxCodeId
  )
  ON CONFLICT (type_id, netsuite_account_id) DO UPDATE
  SET category_id = CASE
      WHEN 'categoryId' = ANY ($cleared!::TEXT[]) THEN NULL
      ELSE COALESCE(EXCLUDED.category_id, mapping.category_id)
    END,
    account_id = CASE
      WHEN 'accountId' = ANY ($cleared!::TEXT[]) THEN NULL
      ELSE COALESCE(EXCLUDED.account_id, mapping.account_id)
    END,
    trip_tax_code_id = CASE
      WHEN 'tripTaxCodeId' = ANY ($cleared!::TEXT[]) THEN NULL
      ELSE COALESCE(EXCLUDED.trip_tax_code_id, mapping.trip_tax_code_id)
    END,
    local_tax_code_id = CASE
      WHEN 'localTaxCodeId' = ANY ($cleared!::TEXT[]) THEN NULL
      ELSE COALESCE(EXCLUDED.local_tax_code_id, mapping.local_tax_code_id)
    END
  RETURNING *;`;

const deleteEmptyNetSuiteExpenseMappings = sql<IDeleteEmptyNetSuiteExpenseMappingsQuery>`
  DELETE FROM accounter_schema.netsuite_expense_mappings
  WHERE owner_id = $ownerId!
    AND netsuite_account_id = $netsuiteAccountId!
    AND type_id IN $$typeIds!
    AND category_id IS NULL
    AND account_id IS NULL
    AND trip_tax_code_id IS NULL
    AND local_tax_code_id IS NULL
  RETURNING type_id;`;

const getNetSuiteGroupCompanies = sql<IGetNetSuiteGroupCompaniesQuery>`
  SELECT *
  FROM accounter_schema.netsuite_group_companies
  WHERE owner_id = $ownerId!
    AND netsuite_account_id = $netsuiteAccountId!;`;

const upsertNetSuiteGroupCompany = sql<IUpsertNetSuiteGroupCompanyQuery>`
  INSERT INTO accounter_schema.netsuite_group_companies AS company (
    owner_id, netsuite_account_id, subsidiary_id, receivable_account_id, payable_account_id
  )
  VALUES (
    $ownerId!, $netsuiteAccountId!, $subsidiaryId!, $receivableAccountId, $payableAccountId
  )
  ON CONFLICT (owner_id, netsuite_account_id, subsidiary_id) DO UPDATE
  SET receivable_account_id = CASE
      WHEN 'receivableAccountId' = ANY ($cleared!::TEXT[]) THEN NULL
      ELSE COALESCE(EXCLUDED.receivable_account_id, company.receivable_account_id)
    END,
    payable_account_id = CASE
      WHEN 'payableAccountId' = ANY ($cleared!::TEXT[]) THEN NULL
      ELSE COALESCE(EXCLUDED.payable_account_id, company.payable_account_id)
    END
  RETURNING *;`;

export type NetSuiteListKind =
  'SUBSIDIARY' | 'ACCOUNT' | 'EXPENSE_CATEGORY' | 'TAX_CODE' | 'EMPLOYEE' | 'FORM';

/** A row of one of NetSuite's lists, to be stored */
export type NetSuiteListEntry = {
  id: string;
  number: string | null;
  name: string;
  details: Record<string, unknown>;
  isInactive: boolean;
};

export type NetSuiteListRow = IGetNetSuiteRecordsResult;
export type NetSuiteSettingsRow = IGetNetSuiteSettingsResult;
export type NetSuiteExpenseMappingRow = IGetNetSuiteExpenseMappingsResult;
export type NetSuiteGroupCompanyRow = IGetNetSuiteGroupCompaniesResult;

/** A choice to store: null clears the one that is there, and one that is left out stays as it is */
type Choice = string | null | undefined;

export type NetSuiteExpenseMappingValues = {
  typeId: string;
  categoryId?: Choice;
  accountId?: Choice;
  tripTaxCodeId?: Choice;
  localTaxCodeId?: Choice;
};

export type NetSuiteGroupCompanyValues = {
  subsidiaryId: string;
  receivableAccountId?: Choice;
  payableAccountId?: Choice;
};

/** The names of the choices to clear. An empty text is no choice either. */
function clearedOf(values: Record<string, Choice>): string[] {
  return Object.keys(values).filter(name => values[name] === null || values[name] === '');
}

/**
 * How a business works with its NetSuite account: its settings, what its expense types are booked
 * with there, how it charges other companies of its group, and a stored copy of NetSuite's own lists
 * to choose from.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class NetSuiteSettingsProvider {
  constructor(private db: TenantAwareDBClient) {}

  public async getSettings(
    ownerId: string,
    client?: PoolClient,
  ): Promise<NetSuiteSettingsRow | null> {
    const [row] = await getNetSuiteSettings.run({ ownerId }, client ?? this.db);
    return row ?? null;
  }

  public async saveSettings(
    params: IUpsertNetSuiteSettingsParams,
    client?: PoolClient,
  ): Promise<NetSuiteSettingsRow> {
    const [row] = await upsertNetSuiteSettings.run(params, client ?? this.db);
    if (!row) {
      throw new Error('Failed to save the NetSuite settings');
    }
    return row;
  }

  /** The stored lists of one NetSuite account, by number and name */
  public getRecords(
    ownerId: string,
    netsuiteAccountId: string,
    kinds: NetSuiteListKind[],
  ): Promise<NetSuiteListRow[]> {
    return getNetSuiteRecords.run({ ownerId, netsuiteAccountId, kinds }, this.db);
  }

  /** The stored subsidiaries of a NetSuite account, for names in a list of documents */
  public subsidiariesLoader = new DataLoader(
    (accounts: ReadonlyArray<{ ownerId: string; netsuiteAccountId: string }>) =>
      Promise.all(
        accounts.map(({ ownerId, netsuiteAccountId }) =>
          this.getRecords(ownerId, netsuiteAccountId, ['SUBSIDIARY']),
        ),
      ),
    { cacheKeyFn: ({ ownerId, netsuiteAccountId }) => `${ownerId}/${netsuiteAccountId}` },
  );

  /** Stores the lists read from NetSuite in place of the ones stored before */
  public async replaceRecords(
    ownerId: string,
    netsuiteAccountId: string,
    lists: ReadonlyMap<NetSuiteListKind, readonly NetSuiteListEntry[]>,
  ): Promise<void> {
    await this.db.transaction(async client => {
      for (const [kind, records] of lists) {
        await replaceNetSuiteRecords.run(
          { ownerId, netsuiteAccountId, kind, records: JSON.stringify(records) },
          client,
        );
      }
      await setNetSuiteListsRefreshed.run({ ownerId }, client);
    });
    this.subsidiariesLoader.clearAll();
  }

  public getMappings(
    ownerId: string,
    netsuiteAccountId: string,
    client?: PoolClient,
  ): Promise<NetSuiteExpenseMappingRow[]> {
    return getNetSuiteExpenseMappings.run({ ownerId, netsuiteAccountId }, client ?? this.db);
  }

  /** A mapping with nothing in it is removed: its type falls back to the general settings */
  public async saveMappings(
    ownerId: string,
    netsuiteAccountId: string,
    mappings: readonly NetSuiteExpenseMappingValues[],
    client?: PoolClient,
  ): Promise<void> {
    if (mappings.length === 0) {
      return;
    }
    const save = async (scope: PoolClient) => {
      for (const mapping of mappings) {
        await upsertNetSuiteExpenseMapping.run(
          {
            ownerId,
            netsuiteAccountId,
            typeId: mapping.typeId,
            categoryId: mapping.categoryId || null,
            accountId: mapping.accountId || null,
            tripTaxCodeId: mapping.tripTaxCodeId || null,
            localTaxCodeId: mapping.localTaxCodeId || null,
            cleared: clearedOf(mapping),
          },
          scope,
        );
      }
      await deleteEmptyNetSuiteExpenseMappings.run(
        { ownerId, netsuiteAccountId, typeIds: mappings.map(mapping => mapping.typeId) },
        scope,
      );
    };
    await (client ? save(client) : this.db.transaction(save));
  }

  /** The other companies of the group that somebody chose accounts for */
  public getGroupCompanies(
    ownerId: string,
    netsuiteAccountId: string,
  ): Promise<NetSuiteGroupCompanyRow[]> {
    return getNetSuiteGroupCompanies.run({ ownerId, netsuiteAccountId }, this.db);
  }

  public async saveGroupCompany(
    ownerId: string,
    netsuiteAccountId: string,
    company: NetSuiteGroupCompanyValues,
  ): Promise<void> {
    await upsertNetSuiteGroupCompany.run(
      {
        ownerId,
        netsuiteAccountId,
        subsidiaryId: company.subsidiaryId,
        receivableAccountId: company.receivableAccountId || null,
        payableAccountId: company.payableAccountId || null,
        cleared: clearedOf(company),
      },
      this.db,
    );
  }
}
