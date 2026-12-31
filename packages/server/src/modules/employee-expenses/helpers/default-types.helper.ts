import type { ExpenseScope, TripCategory } from './expense-rules.helper.js';

type DefaultType = {
  english: string;
  hebrew: string;
  scope: ExpenseScope;
  tripCategory: TripCategory | null;
  needsReceipt: boolean;
};

/**
 * What most businesses need. On a trip, local transport and phone costs count as subsistence, which
 * has a daily ceiling: an accountant who deducts them in full gives their type the category Other.
 */
export const DEFAULT_EXPENSE_TYPES: readonly DefaultType[] = [
  {
    english: 'Flight',
    hebrew: 'טיסה',
    scope: 'TRIP',
    tripCategory: 'FLIGHT',
    needsReceipt: true,
  },
  {
    english: 'Hotel',
    hebrew: 'מלון',
    scope: 'TRIP',
    tripCategory: 'ACCOMMODATION',
    needsReceipt: true,
  },
  {
    english: 'Meals',
    hebrew: 'ארוחות',
    scope: 'BOTH',
    tripCategory: 'TRAVEL_AND_SUBSISTENCE',
    needsReceipt: true,
  },
  {
    english: 'Per diem',
    hebrew: 'אש״ל',
    scope: 'TRIP',
    tripCategory: 'TRAVEL_AND_SUBSISTENCE',
    needsReceipt: false,
  },
  {
    english: 'Taxi and public transport',
    hebrew: 'מוניות ותחבורה ציבורית',
    scope: 'BOTH',
    tripCategory: 'TRAVEL_AND_SUBSISTENCE',
    needsReceipt: true,
  },
  {
    english: 'Car rental and its fuel',
    hebrew: 'השכרת רכב ודלק לרכב השכור',
    scope: 'TRIP',
    tripCategory: 'CAR_RENTAL',
    needsReceipt: true,
  },
  {
    english: 'Fuel and parking',
    hebrew: 'דלק וחניה',
    scope: 'LOCAL',
    tripCategory: null,
    needsReceipt: true,
  },
  {
    english: 'Conference',
    hebrew: 'כנס',
    scope: 'BOTH',
    tripCategory: 'OTHER',
    needsReceipt: true,
  },
  {
    english: 'Hosting guests',
    hebrew: 'אירוח',
    scope: 'BOTH',
    tripCategory: 'OTHER',
    needsReceipt: true,
  },
  {
    english: 'Phone and internet',
    hebrew: 'טלפון ואינטרנט',
    scope: 'BOTH',
    tripCategory: 'TRAVEL_AND_SUBSISTENCE',
    needsReceipt: true,
  },
  {
    english: 'Office supplies',
    hebrew: 'ציוד משרדי',
    scope: 'LOCAL',
    tripCategory: null,
    needsReceipt: true,
  },
  {
    english: 'Other',
    hebrew: 'אחר',
    scope: 'BOTH',
    tripCategory: 'OTHER',
    needsReceipt: true,
  },
];
