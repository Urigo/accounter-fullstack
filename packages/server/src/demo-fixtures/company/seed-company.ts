import type { Client, PoolClient } from 'pg';
import {
  buildDemoCompany,
  DEMO_AS_OF,
  DEMO_YEAR,
  type DemoCompany,
  type DemoCompanyOptions,
} from './company.js';
import { addDays, demoId } from './helpers.js';

/**
 * Loads the demo company into a database that `seedAdminCore` has prepared (the owner business and
 * its admin context exist, under their generic names).
 *
 * It writes what a real business has before any ledger is generated: the company's profile, its
 * counterparties, accounts, charges, transactions, documents and payroll. The ledger is the
 * server's to write (`generate-ledger.ts`).
 *
 * Meant for an empty tenant. Every insert carries a deterministic id, so a second run over the
 * same database changes nothing rather than doubling the rows; it does not remove rows an earlier,
 * different version of the company left behind.
 */

type Db = Client | PoolClient;

/** One multi-row insert: `rows` are objects with the same keys, which are the column names. */
async function insertRows(
  db: Db,
  table: string,
  rows: Record<string, unknown>[],
  options: { onConflict?: string; casts?: Record<string, string> } = {},
): Promise<void> {
  if (!rows.length) {
    return;
  }
  const columns = Object.keys(rows[0]!);
  // Stay well under the protocol's limit of 65,535 parameters in a statement.
  const chunkSize = Math.max(1, Math.floor(2000 / columns.length));
  for (let start = 0; start < rows.length; start += chunkSize) {
    const chunk = rows.slice(start, start + chunkSize);
    const values: unknown[] = [];
    const tuples = chunk.map(row => {
      const placeholders = columns.map(column => {
        values.push(row[column] ?? null);
        const cast = options.casts?.[column];
        return cast ? `$${values.length}::${cast}` : `$${values.length}`;
      });
      return `(${placeholders.join(', ')})`;
    });
    await db.query(
      `INSERT INTO accounter_schema.${table} (${columns.join(', ')})
       VALUES ${tuples.join(', ')}
       ${options.onConflict ?? 'ON CONFLICT DO NOTHING'}`,
      values,
    );
  }
}

/** The day a transaction reached the books: the day after the bank charged it, today at most. */
function importDay(debitDate: string): string {
  const nextDay = addDays(debitDate, 1);
  return nextDay > DEMO_AS_OF ? DEMO_AS_OF : nextDay;
}

export async function seedDemoCompany(
  db: Db,
  options: DemoCompanyOptions = {},
): Promise<DemoCompany> {
  const company = buildDemoCompany(options);
  const { ownerId } = company;

  const admin = await db.query(`SELECT 1 FROM accounter_schema.businesses_admin WHERE id = $1`, [
    ownerId,
  ]);
  if (!admin.rowCount) {
    throw new Error(
      `The demo company needs the admin context of business ${ownerId}: run seedAdminCore first`,
    );
  }

  // Every table is under row-level security by owner. A superuser connection passes it anyway;
  // any other role needs the owner pinned for the session.
  await db.query(`SELECT set_config('app.current_business_id', $1, false)`, [ownerId]);

  // -- the company itself ---------------------------------------------------------------------

  const { profile } = company;
  await db.query(`UPDATE accounter_schema.financial_entities SET name = $2 WHERE id = $1`, [
    ownerId,
    profile.name,
  ]);
  await db.query(
    `UPDATE accounter_schema.businesses
     SET hebrew_name = $2, vat_number = $3, address = $4, city = $5, zip_code = $6, email = $7,
         website = $8
     WHERE id = $1`,
    [
      ownerId,
      profile.hebrewName,
      profile.vatNumber,
      profile.address,
      profile.city,
      profile.zipCode,
      profile.email,
      profile.website,
    ],
  );
  for (const entity of company.coreEntityNames) {
    await db.query(`UPDATE accounter_schema.financial_entities SET name = $2 WHERE id = $1`, [
      entity.id,
      entity.name,
    ]);
  }

  // -- tax categories, counterparties, tags ---------------------------------------------------

  await insertRows(
    db,
    'financial_entities',
    [
      ...company.taxCategories.map(category => ({
        id: category.id,
        name: category.name,
        type: 'tax_category',
        owner_id: ownerId,
        created_at: `${DEMO_YEAR - 4}-01-02T08:00:00Z`,
      })),
      ...company.businesses.map(business => ({
        id: business.id,
        name: business.name,
        type: 'business',
        owner_id: ownerId,
        created_at: `${business.since}T08:00:00Z`,
      })),
    ],
    { onConflict: 'ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name' },
  );
  await insertRows(
    db,
    'tax_categories',
    company.taxCategories.map(category => ({ id: category.id, owner_id: ownerId })),
  );
  await insertRows(
    db,
    'businesses',
    company.businesses.map(business => ({
      id: business.id,
      hebrew_name: business.hebrewName,
      vat_number: business.vatNumber,
      address: business.address,
      city: business.city,
      zip_code: business.zipCode,
      email: business.email,
      website: business.website,
      country: business.country,
      no_invoices_required: business.noInvoicesRequired,
      optional_vat: business.optionalVat,
      owner_id: ownerId,
    })),
  );
  await insertRows(db, 'business_tax_category_match', [
    ...company.businesses
      .filter(business => business.taxCategoryId)
      .map(business => ({
        business_id: business.id,
        owner_id: ownerId,
        tax_category_id: business.taxCategoryId,
      })),
    ...company.authorityTaxCategories.map(match => ({
      business_id: match.businessId,
      owner_id: ownerId,
      tax_category_id: match.taxCategoryId,
    })),
  ]);
  await insertRows(
    db,
    'clients',
    company.businesses
      .filter(business => business.client)
      .map(business => ({
        business_id: business.id,
        remark: business.client!.remark,
        emails: business.client!.emails,
        document_type: 'INVOICE',
        owner_id: ownerId,
      })),
  );
  await insertRows(
    db,
    'tags',
    company.tags.map(tag => ({ id: tag.id, name: tag.name, owner_id: ownerId })),
  );

  // -- the admin context the company fills in -------------------------------------------------

  const contextColumns = Object.keys(company.adminContext);
  await db.query(
    `UPDATE accounter_schema.businesses_admin
     SET registration_date = $2, company_tax_id = $3,
         ${contextColumns.map((column, index) => `${column} = $${index + 4}`).join(', ')}
     WHERE id = $1`,
    [
      ownerId,
      profile.registrationDate,
      profile.vatNumber,
      ...contextColumns.map(column => company.adminContext[column]),
    ],
  );

  // -- accounts -------------------------------------------------------------------------------

  await insertRows(
    db,
    'financial_accounts',
    company.accounts.map(account => ({
      id: account.id,
      account_number: account.accountNumber,
      account_name: account.name,
      private_business: 'business',
      owner: ownerId,
      type: account.type,
      owner_id: ownerId,
    })),
  );
  await insertRows(
    db,
    'financial_bank_accounts',
    company.accounts
      .filter(account => account.bank)
      .map(account => ({
        id: account.id,
        bank_number: account.bank!.bankNumber,
        branch_number: account.bank!.branchNumber,
        owner_id: ownerId,
      })),
  );
  await insertRows(
    db,
    'financial_accounts_tax_categories',
    company.accounts.flatMap(account =>
      Object.entries(account.taxCategoryIds).map(([currency, taxCategoryId]) => ({
        financial_account_id: account.id,
        currency,
        tax_category_id: taxCategoryId,
        owner_id: ownerId,
      })),
    ),
  );

  // -- exchange rates (a table every tenant shares) -------------------------------------------

  await insertRows(
    db,
    'exchange_rates',
    company.exchangeRates.map(rate => ({
      exchange_date: rate.date,
      usd: rate.usd,
      eur: rate.eur,
      gbp: rate.gbp,
      cad: rate.cad,
      jpy: rate.jpy,
      aud: rate.aud,
      sek: rate.sek,
    })),
    {
      onConflict: `ON CONFLICT (exchange_date) DO UPDATE SET usd = EXCLUDED.usd, eur = EXCLUDED.eur,
        gbp = EXCLUDED.gbp, cad = EXCLUDED.cad, jpy = EXCLUDED.jpy, aud = EXCLUDED.aud,
        sek = EXCLUDED.sek`,
    },
  );

  // -- charges, transactions, documents -------------------------------------------------------

  await insertRows(
    db,
    'charges',
    company.charges.map(charge => ({
      id: charge.id,
      owner_id: ownerId,
      type: charge.type,
      accountant_status: charge.accountantStatus,
      user_description: charge.description,
      tax_category_id: charge.taxCategoryId,
      invoice_payment_currency_diff: charge.invoicePaymentCurrencyDiff || null,
      // A charge is listed in the order it was created when two share a date.
      created_at: `${charge.date}T08:00:00Z`,
      updated_at: `${charge.date}T08:00:00Z`,
    })),
  );
  await insertRows(
    db,
    'charge_tags',
    company.charges.flatMap(charge =>
      charge.tagIds.map(tagId => ({ charge_id: charge.id, tag_id: tagId, owner_id: ownerId })),
    ),
  );
  await insertRows(
    db,
    'charge_unbalanced_ledger_businesses',
    company.charges.flatMap(charge =>
      charge.unbalancedBusinesses.map(entry => ({
        charge_id: charge.id,
        business_id: entry.businessId,
        remark: entry.remark,
        owner_id: ownerId,
      })),
    ),
  );

  // A transaction hangs off a row of the raw list, which stands for the bank's or the card
  // company's own record. The demo has no such record, so each gets a bare row keyed by an id of
  // its own (the column no scraper trigger watches).
  const rawIds = new Map(
    company.transactions.map(transaction => [
      transaction.id,
      {
        id: demoId('raw-transaction', transaction.id),
        key: demoId('raw-transaction-key', transaction.id),
      },
    ]),
  );
  await insertRows(
    db,
    'transactions_raw_list',
    company.transactions.map(transaction => ({
      id: rawIds.get(transaction.id)!.id,
      etherscan_id: rawIds.get(transaction.id)!.key,
    })),
  );
  await insertRows(
    db,
    'transactions',
    company.transactions.map(transaction => ({
      id: transaction.id,
      account_id: transaction.accountId,
      charge_id: transaction.chargeId,
      source_id: rawIds.get(transaction.id)!.id,
      source_description: transaction.description,
      currency: transaction.currency,
      event_date: transaction.eventDate,
      debit_date: transaction.debitDate,
      amount: transaction.amount,
      current_balance: transaction.currentBalance,
      business_id: transaction.businessId,
      is_fee: transaction.isFee,
      source_reference: transaction.reference,
      source_origin: 'DEMO',
      // What the ledger shows as the reference of the record it writes for the transaction.
      origin_key: `${transaction.debitDate.replaceAll('-', '')}-${transaction.reference}`,
      currency_rate: 1,
      owner_id: ownerId,
      // When the bank's record was imported: the morning after it was charged. The newest one is
      // what the header reads as the time of the last sync.
      created_at: `${importDay(transaction.debitDate)}T05:30:00Z`,
    })),
  );
  await insertRows(
    db,
    'documents',
    company.documents.map(document => ({
      id: document.id,
      image_url: document.imageUrl,
      file_url: document.fileUrl,
      type: document.type,
      serial_number: document.serialNumber,
      date: document.date,
      total_amount: document.totalAmount,
      currency_code: document.currency,
      vat_amount: document.vatAmount,
      charge_id: document.chargeId,
      debtor_id: document.debtorId,
      creditor_id: document.creditorId,
      allocation_number: document.allocationNumber,
      description: document.description,
      is_reviewed: document.type !== 'UNPROCESSED',
      owner_id: ownerId,
      created_at: `${document.date ?? DEMO_AS_OF}T09:00:00Z`,
    })),
  );

  // -- payroll --------------------------------------------------------------------------------

  const { payroll } = company;
  await insertRows(
    db,
    'pension_funds',
    payroll.funds.map(fund => ({
      id: fund.id,
      name: company.businesses.find(business => business.id === fund.id)!.name,
      type: fund.type,
      owner_id: ownerId,
    })),
  );
  await insertRows(
    db,
    'employees',
    payroll.employees.map(employee => ({
      business_id: employee.id,
      owner_id: ownerId,
      employer: ownerId,
      first_name: employee.firstName,
      last_name: employee.lastName,
      national_id: employee.nationalId,
      birth_date: employee.birthDate,
      gender: employee.gender,
      role_status: employee.role,
      email: employee.email,
      israel_resident: true,
      start_work_date: employee.startDate,
      bank_number: employee.bank.bankNumber,
      branch_number: employee.bank.branchNumber,
      account_number: employee.bank.accountNumber,
      pension_fund_id: employee.funds.find(fund => fund.kind === 'PENSION')?.fundId ?? null,
      employment_type: 'ISRAELI_EMPLOYEE',
    })),
  );
  await insertRows(
    db,
    'employee_terms',
    payroll.employees.map(employee => ({
      id: demoId('employee-terms', employee.id),
      owner_id: ownerId,
      employee_id: employee.id,
      effective_from: employee.terms.effectiveFrom,
      pay_basis: 'MONTHLY',
      base_salary: employee.terms.baseSalary,
      currency: 'ILS',
      job_percentage: employee.terms.jobPercentage,
      work_days_per_week: 5,
    })),
  );
  await insertRows(
    db,
    'employee_fund_accounts',
    payroll.employees.flatMap(employee =>
      employee.funds.map(fund => ({
        id: demoId('employee-fund', `${employee.id}:${fund.kind}`),
        owner_id: ownerId,
        employee_id: employee.id,
        fund_kind: fund.kind,
        fund_id: fund.fundId,
        effective_from: fund.effectiveFrom,
        policy_number: fund.policyNumber,
        employee_rate: fund.rates.employee,
        employer_rate: fund.rates.employer,
        severance_rate: fund.rates.severance,
        section_14: fund.section14,
      })),
    ),
  );
  await insertRows(
    db,
    'employee_tax_profiles',
    payroll.employees.map(employee => ({
      id: demoId('employee-tax-profile', `${employee.id}:${employee.taxProfile.taxYear}`),
      owner_id: ownerId,
      employee_id: employee.id,
      tax_year: employee.taxProfile.taxYear,
      effective_from: employee.taxProfile.effectiveFrom,
      marital_status: employee.taxProfile.maritalStatus,
      spouse_has_income: employee.taxProfile.spouseHasIncome,
      children: JSON.stringify(employee.taxProfile.children),
      degrees: JSON.stringify(employee.taxProfile.degrees),
      signed_at: employee.taxProfile.signedAt,
    })),
    { casts: { children: 'jsonb', degrees: 'jsonb' } },
  );
  await insertRows(
    db,
    'employee_leave_balances',
    payroll.employees.map(employee => ({
      id: demoId('employee-leave', employee.id),
      owner_id: ownerId,
      employee_id: employee.id,
      as_of_month: employee.openingLeave.asOfMonth,
      vacation_days: employee.openingLeave.vacationDays,
      sickness_days: employee.openingLeave.sicknessDays,
    })),
  );
  await insertRows(db, 'payroll_employer_settings', [
    {
      owner_id: ownerId,
      deduction_file_number: payroll.employer.deductionFileNumber,
      national_insurance_file_number: payroll.employer.nationalInsuranceFileNumber,
      contact_first_name: payroll.employer.contactFirstName,
      contact_last_name: payroll.employer.contactLastName,
      contact_email: payroll.employer.contactEmail,
      bank_number: payroll.employer.bankNumber,
      branch_number: payroll.employer.branchNumber,
      account_number: payroll.employer.accountNumber,
    },
  ]);
  await insertRows(
    db,
    'payroll_runs',
    payroll.months.map(month => ({
      id: month.runId,
      owner_id: ownerId,
      month: month.month,
      status: 'FINALIZED',
      totals: JSON.stringify(month.totals),
      rules_version: month.rulesVersion,
      charge_id: month.chargeId,
      approved_at: month.finalizedAt,
      finalized_at: month.finalizedAt,
      created_at: month.finalizedAt,
      updated_at: month.finalizedAt,
    })),
    { casts: { totals: 'jsonb' } },
  );
  await insertRows(
    db,
    'payslips',
    payroll.months.flatMap(month =>
      month.payslips.map(payslip => ({
        id: payslip.id,
        owner_id: ownerId,
        run_id: month.runId,
        employee_id: payslip.employeeId,
        month: month.month,
        gross: payslip.gross,
        net: payslip.net,
        employer_cost: payslip.employerCost,
        result: JSON.stringify(payslip.result),
        ytd: JSON.stringify(payslip.result.ytd),
        created_at: month.finalizedAt,
        updated_at: month.finalizedAt,
      })),
    ),
    { casts: { result: 'jsonb', ytd: 'jsonb' } },
  );
  await insertRows(
    db,
    'salaries',
    payroll.months.flatMap(month =>
      month.salaries.map(record => ({
        owner_id: record.ownerId,
        charge_id: record.chargeId,
        employee_id: record.employeeId,
        employer: record.employer,
        employee: record.employee,
        month: record.month,
        direct_payment_amount: record.directPaymentAmount,
        base_salary: record.baseSalary,
        global_additional_hours: record.globalAdditionalHours,
        bonus: record.bonus,
        gift: record.gift,
        recovery: record.recovery,
        vacation_takeout: record.vacationTakeout,
        reserve_duty_pay: record.reserveDutyPay,
        voluntary_deductions: record.voluntaryDeductions,
        travel_and_subsistence: record.travelAndSubsistence,
        tax_amount: record.taxAmount,
        social_security_amount_employee: record.socialSecurityAmountEmployee,
        social_security_amount_employer: record.socialSecurityAmountEmployer,
        health_payment_amount: record.healthPaymentAmount,
        pension_employee_amount: record.pensionEmployeeAmount,
        pension_employee_percentage: record.pensionEmployeePercentage,
        pension_employer_amount: record.pensionEmployerAmount,
        pension_employer_percentage: record.pensionEmployerPercentage,
        compensations_employer_amount: record.compensationsEmployerAmount,
        compensations_employer_percentage: record.compensationsEmployerPercentage,
        pension_fund_id: record.pensionFundId,
        training_fund_employee_amount: record.trainingFundEmployeeAmount,
        training_fund_employee_percentage: record.trainingFundEmployeePercentage,
        training_fund_employer_amount: record.trainingFundEmployerAmount,
        training_fund_employer_percentage: record.trainingFundEmployerPercentage,
        training_fund_id: record.trainingFundId,
        zkufot: record.zkufot,
        work_days: record.workDays,
        hours: record.hours,
        hourly_rate: record.hourlyRate,
        job_percentage: record.jobPercentage,
        source: record.source,
        vacation_days_accrued: record.vacationDaysAccrued,
        vacation_days_taken: record.vacationDaysTaken,
        vacation_days_redeemed: record.vacationDaysRedeemed,
        vacation_days_balance: record.vacationDaysBalance,
        sickness_days_accrued: record.sicknessDaysAccrued,
        sickness_days_taken: record.sicknessDaysTaken,
        sickness_days_balance: record.sicknessDaysBalance,
      })),
    ),
  );

  return company;
}
