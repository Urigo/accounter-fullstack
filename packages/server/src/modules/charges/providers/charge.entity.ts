import { Column, Entity, PrimaryColumn } from 'typeorm';

/*
 * The `accounter_schema.charges` table as a TypeORM entity. It is the single hand-written
 * description of the table: the query builders use it to resolve the table and its columns, and
 * the row types the rest of the server imports (`IGetChargesByIdsResult` and friends) are derived
 * from it below.
 *
 * Property names are the column names, snake_case, because every query here returns raw `pg` rows
 * (see `typeorm.ts`), and those carry the column names. Every column spells out its type, so
 * nothing depends on `emitDecoratorMetadata` (which the test transformer does not emit).
 *
 * `updated_at` is a plain column, not `@UpdateDateColumn`: a trigger maintains it, and TypeORM would
 * otherwise add `updated_at = CURRENT_TIMESTAMP` to every UPDATE it builds.
 */

export const CHARGE_TYPES = [
  'BANK_DEPOSIT',
  'BUSINESS_TRIP',
  'COMMON',
  'CONVERSION',
  'CREDITCARD_BANK',
  'DIVIDEND',
  'FINANCIAL',
  'FOREIGN_SECURITIES',
  'INTERNAL',
  'PAYROLL',
  'VAT',
] as const;
export type charge_type = (typeof CHARGE_TYPES)[number];

export const ACCOUNTANT_STATUSES = ['APPROVED', 'PENDING', 'UNAPPROVED'] as const;
export type accountant_status = (typeof ACCOUNTANT_STATUSES)[number];

/** `accounter_schema.currency`; no charges column has it, the enriched charge rows do. */
export type currency =
  'AUD' | 'CAD' | 'ETH' | 'EUR' | 'GBP' | 'GRT' | 'ILS' | 'JPY' | 'SEK' | 'USD' | 'USDC';

@Entity({ schema: 'accounter_schema', name: 'charges' })
export class ChargeEntity {
  @PrimaryColumn({ type: 'uuid' })
  id!: string;

  @Column({ type: 'uuid' })
  owner_id!: string;

  @Column({ type: 'enum', enum: CHARGE_TYPES, enumName: 'charge_type', nullable: true })
  type!: charge_type | null;

  @Column({ type: 'enum', enum: ACCOUNTANT_STATUSES, enumName: 'accountant_status' })
  accountant_status!: accountant_status;

  @Column({ type: 'text', nullable: true })
  user_description!: string | null;

  @Column({ type: 'uuid', nullable: true })
  tax_category_id!: string | null;

  @Column({ type: 'boolean', nullable: true })
  invoice_payment_currency_diff!: boolean | null;

  @Column({ type: 'boolean' })
  is_property!: boolean;

  @Column({ type: 'boolean' })
  optional_vat!: boolean;

  @Column({ type: 'boolean' })
  documents_optional_flag!: boolean;

  @Column({ type: 'timestamptz' })
  created_at!: Date;

  @Column({ type: 'timestamptz' })
  updated_at!: Date;
}

/** A `charges` row as `pg` returns it: the entity's fields as a plain object. */
export type ChargeRow = { [K in keyof ChargeEntity]: ChargeEntity[K] };
