import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import type { PayrollEmployer, PayrollEmployerSettings } from '../helpers/payroll-forms.js';
import type {
  IGetPayrollEmployerSettingsQuery,
  IGetPayrollEmployerSettingsResult,
  IUpsertPayrollEmployerSettingsParams,
  IUpsertPayrollEmployerSettingsQuery,
} from '../types.js';

const getPayrollEmployerSettings = sql<IGetPayrollEmployerSettingsQuery>`
  SELECT *
  FROM accounter_schema.payroll_employer_settings
  WHERE owner_id = $ownerId!;`;

const upsertPayrollEmployerSettings = sql<IUpsertPayrollEmployerSettingsQuery>`
  INSERT INTO accounter_schema.payroll_employer_settings (
    owner_id, deduction_file_number, national_insurance_file_number, masav_institution_code,
    masav_sender_code, contact_first_name, contact_last_name, contact_phone, contact_mobile,
    contact_email, bank_number, branch_number, account_number, updated_by
  )
  VALUES (
    $ownerId!, $deductionFileNumber, $nationalInsuranceFileNumber, $masavInstitutionCode,
    $masavSenderCode, $contactFirstName, $contactLastName, $contactPhone, $contactMobile,
    $contactEmail, $bankNumber, $branchNumber, $accountNumber, $userId
  )
  ON CONFLICT (owner_id) DO UPDATE SET
    deduction_file_number = excluded.deduction_file_number,
    national_insurance_file_number = excluded.national_insurance_file_number,
    masav_institution_code = excluded.masav_institution_code,
    masav_sender_code = excluded.masav_sender_code,
    contact_first_name = excluded.contact_first_name,
    contact_last_name = excluded.contact_last_name,
    contact_phone = excluded.contact_phone,
    contact_mobile = excluded.contact_mobile,
    contact_email = excluded.contact_email,
    bank_number = excluded.bank_number,
    branch_number = excluded.branch_number,
    account_number = excluded.account_number,
    updated_by = excluded.updated_by
  RETURNING *;`;

export type PayrollEmployerSettingsRow = IGetPayrollEmployerSettingsResult;

export function settingsOfRow(
  row: PayrollEmployerSettingsRow | null,
): PayrollEmployerSettings | null {
  if (!row) {
    return null;
  }
  return {
    deductionFileNumber: row.deduction_file_number,
    nationalInsuranceFileNumber: row.national_insurance_file_number,
    masavInstitutionCode: row.masav_institution_code,
    masavSenderCode: row.masav_sender_code,
    contact: {
      firstName: row.contact_first_name,
      lastName: row.contact_last_name,
      phone: row.contact_phone,
      mobile: row.contact_mobile,
      email: row.contact_email,
    },
    bank: {
      bankNumber: row.bank_number,
      branchNumber: row.branch_number,
      accountNumber: row.account_number,
    },
  };
}

function translateCheckError(error: unknown): unknown {
  const { code, constraint } = (error ?? {}) as { code?: string; constraint?: string };
  if (code === '23514') {
    return new GraphQLError(
      `A payroll employer setting has the wrong format (${constraint ?? ''})`,
      {
        extensions: { code: 'BAD_USER_INPUT' },
      },
    );
  }
  return error;
}

/** The employer's payroll registrations: deduction file, Bituach Leumi file, MASAV codes. */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class PayrollEmployerSettingsProvider {
  constructor(
    private db: TenantAwareDBClient,
    private businessesProvider: BusinessesProvider,
    private financialEntitiesProvider: FinancialEntitiesProvider,
  ) {}

  private cache = new Map<string, Promise<PayrollEmployerSettingsRow | null>>();

  public getSettings(ownerId: string): Promise<PayrollEmployerSettingsRow | null> {
    let cached = this.cache.get(ownerId);
    if (!cached) {
      cached = getPayrollEmployerSettings.run({ ownerId }, this.db).then(([row]) => row ?? null);
      this.cache.set(ownerId, cached);
    }
    return cached;
  }

  public async upsertSettings(
    params: IUpsertPayrollEmployerSettingsParams,
  ): Promise<PayrollEmployerSettingsRow> {
    try {
      const [row] = await upsertPayrollEmployerSettings.run(params, this.db);
      this.cache.clear();
      return row;
    } catch (error) {
      throw translateCheckError(error);
    }
  }

  /** The employer as forms and files show it: business details and payroll registrations. */
  public async getEmployer(ownerId: string): Promise<PayrollEmployer> {
    const [entity, business, settings] = await Promise.all([
      this.financialEntitiesProvider.getFinancialEntityByIdLoader.load(ownerId),
      this.businessesProvider.getBusinessByIdLoader.load(ownerId),
      this.getSettings(ownerId),
    ]);
    return {
      id: ownerId,
      name: entity?.name ?? '',
      companyId: business?.vat_number ?? null,
      address: business?.address ?? null,
      city: business?.city ?? null,
      zipCode: business?.zip_code ?? null,
      phone: business?.phone_number ?? null,
      email: business?.email ?? null,
      settings: settingsOfRow(settings),
    };
  }
}
