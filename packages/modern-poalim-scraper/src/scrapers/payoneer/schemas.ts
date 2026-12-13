import { z } from 'zod';

/**
 * Payoneer's web-app activity API (`account.payoneer.com/api-v1/gw-activity`), as the
 * Transactions screen calls it.
 *
 * Unlike Leumi's `.strict()` schemas, these are loose: only the fields this scraper reads are
 * typed and required, and anything else passes through. The schemas were written from two of
 * the many activity types (incoming payments and withdrawals to a bank), each type's details
 * carry fields of their own, and the full details response is kept as-is (`raw_data`) anyway.
 * A missing or retyped field that is read still fails validation.
 */

/** A localized text: a resource key plus the values its `{{placeholders}}` take. */
const localizedTextSchema = z.looseObject({
  Value: z.string().nullable(),
  ResKey: z.string().nullable(),
  ResParams: z.record(z.string(), z.unknown()).nullable(),
});

export const payoneerActivityListItemSchema = z.looseObject({
  /** The activity item ID the details call takes as `activityItemId`. */
  ActivityId: z.string(),
  /** The activity type the details call takes as `activityType` (10 = payment, 1 = withdrawal). */
  TypeId: z.number(),
  /** UTC, without an offset. */
  Date: z.string(),
  /** 2 = completed. */
  ActivityItemStatus: z.number(),
  Description: localizedTextSchema,
});

export const payoneerActivityListSchema = z.looseObject({
  /** How many items the range holds; more than `Transactions` when the page was cut short. */
  TotalMainTransactionsCount: z.number(),
  Transactions: z.array(payoneerActivityListItemSchema).nullable(),
});

export const payoneerItemDetailsSchema = z.looseObject({
  activityMainData: z.looseObject({
    /** The Payoneer account holder ID. */
    EntityId: z.string(),
    ActivityItemId: z.string(),
    ActivityTypeId: z.number(),
    ActivityItemStatus: z.number().nullable(),
    ActivityDate: z.string(),
    Currency: z.string(),
    /** Change to the balance, fee included. */
    Amount: z.number(),
    Fee: z.number().nullable(),
    Balance: z.number().nullable(),
    IsFinal: z.boolean().nullable(),
    UserDescription: z.string().nullable().optional(),
    GLPSAccountNumber: z.string().nullable().optional(),
  }),
  activityDetails: z
    .looseObject({
      InitiatorName: z.string().nullable().optional(),
      DisplayName: z.string().nullable().optional(),
      PaymentDescription: z.string().nullable().optional(),
      UserDescription: z.string().nullable().optional(),
      PseudoAccount: z.string().nullable().optional(),
      LoadId: z.string().nullable().optional(),
      AccountNumber: z.string().nullable().optional(),
      SourceAmount: z.number().nullable().optional(),
      AmountLoaded: z.number().nullable().optional(),
    })
    .nullable(),
});

/** The web app's English texts, among them the `ActivityDescription_<type>.Text` templates. */
export const payoneerAssetsSchema = z.looseObject({
  resources: z.record(z.string(), z.unknown()),
});

export type PayoneerActivityListItem = z.infer<typeof payoneerActivityListItemSchema>;
export type PayoneerActivityList = z.infer<typeof payoneerActivityListSchema>;
export type PayoneerItemDetails = z.infer<typeof payoneerItemDetailsSchema>;
export type PayoneerAssets = z.infer<typeof payoneerAssetsSchema>;
