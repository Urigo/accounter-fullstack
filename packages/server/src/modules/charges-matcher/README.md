# Charges Matcher Module

This module implements a transaction-document matching system for the Accounter fullstack
application. It provides both manual matching suggestions and automatic matching capabilities for
unmatched charges.

## Overview

The charges-matcher module uses a confidence-based scoring algorithm to identify potential matches
between:

- Charges with only transactions (transaction charges)
- Charges with only accounting documents (document charges)

The system provides two main operations:

1. **Single-Match Query**: Find potential matches for a specific unmatched charge
2. **Auto-Match Mutation**: Automatically match all unmatched charges above a confidence threshold

## Module Structure

```
charges-matcher/
├── index.ts                          # Module exports and GraphQL module definition
├── types.ts                          # TypeScript type definitions
├── typeDefs/
│   └── charges-matcher.graphql.ts    # GraphQL schema definitions
├── resolvers/                        # GraphQL resolvers (to be implemented)
├── providers/                        # Business logic providers (to be implemented)
├── helpers/                          # Helper functions (to be implemented)
└── __tests__/
    ├── test-helpers.ts               # Test utilities and mock factories
    └── test-infrastructure.spec.ts   # Infrastructure tests
```

## Type Definitions

### Shared Types

The module reuses types from existing modules:

- `Transaction`: From `@modules/transactions/types.js` (`IGetTransactionsByIdsResult`)
- `Document`: From `@modules/documents/types.js` (`IGetAllDocumentsResult`)
- `Currency`: Re-exported from documents module
- `DocumentType`: Re-exported from documents module

### GraphQL Response Types

- `ChargeMatch`: Single match with charge ID and confidence score
- `ChargeMatchesResult`: Array of matches (up to 5)
- `MergedCharge`: Record of a merged charge with confidence score
- `AutoMatchChargesResult`: Summary of auto-match operation

### Internal Types

- `AggregatedTransaction`: Aggregated data from multiple transactions
- `AggregatedDocument`: Aggregated data from multiple documents
- `ConfidenceScores`: Individual confidence scores for each matching factor
- `ConfidenceResult`: Complete confidence calculation result
- `ChargeType`: Enum for charge classification (TRANSACTION_ONLY, DOCUMENT_ONLY, MATCHED)
- `ChargeWithData`: Charge with its associated transactions and documents
- `MatchCandidate`: Candidate charge with aggregated data

## Database Schema

The module works with these existing tables:

### charges

- `id`: UUID (primary key)
- `owner_id`: UUID (references businesses)
- Other fields not directly used in matching logic

### transactions

- `id`: UUID
- `charge_id`: UUID (foreign key to charges)
- `amount`: numeric (PostgreSQL numeric type)
- `currency`: enum
- `business_id`: UUID (nullable)
- `event_date`: DATE
- `debit_date`: DATE (nullable)
- `debit_timestamp`: TIMESTAMP (nullable)
- `is_fee`: boolean
- `source_description`: text (nullable)

### documents

- `id`: UUID
- `charge_id`: UUID (foreign key to charges)
- `total_amount`: double precision (nullable)
- `currency_code`: enum (nullable)
- `creditor_id`: UUID (nullable)
- `debtor_id`: UUID (nullable)
- `date`: DATE (nullable)
- `type`: enum (INVOICE, CREDIT_INVOICE, RECEIPT, etc.)
- `serial_number`: text (nullable)

## Testing Infrastructure

### Mock Factories

Test helpers provide factory functions for creating mock data:

```typescript
import {
  createMockTransaction,
  createMockDocument,
  createMockAggregatedTransaction,
  createMockAggregatedDocument
} from './__tests__/test-helpers.js'

// Create a transaction with defaults
const transaction = createMockTransaction()

// Create with overrides
const customTransaction = createMockTransaction({
  amount: '250.00',
  currency: 'USD'
})
```

### Helper Functions

```typescript
import {
  calculateExpectedConfidence,
  roundConfidence,
  isValidConfidenceScore,
  daysDifference,
  isWithinDays
} from './__tests__/test-helpers.js'

// Calculate weighted confidence
const scores = { amount: 0.9, currency: 1.0, business: 0.5, date: 0.8 }
const confidence = calculateExpectedConfidence(scores) // 0.79

// Round to 2 decimal places
const rounded = roundConfidence(0.956789) // 0.96

// Validate score range
isValidConfidenceScore(0.95) // true
isValidConfidenceScore(1.5) // false
```

## Key Concepts

### Unmatched Charge

Only common and business-trip charges are matched (see "Which charges take part"). Such a charge is
considered unmatched if it has:

- ≥1 transactions AND 0 accounting documents, OR
- 0 transactions AND ≥1 accounting documents

**Note**: OTHER, and UNPROCESSED document types don't count toward matched/unmatched status.

### Matched Charge

A charge is considered matched if it has:

- ≥1 transactions AND ≥1 accounting documents

### Accounting Documents

Documents with types: INVOICE, CREDIT_INVOICE, RECEIPT, INVOICE_RECEIPT, PROFORMA

### Confidence Score

A value between 0.00 and 1.00 calculated using:

```
confidence = (amount × 0.4) + (currency × 0.2) + (business × 0.3) + (date × 0.1)
```

Where each component score is between 0.0 and 1.0.

**Date Component Enhancement (v3.0 - Gentle Scoring):**

The date confidence uses "gentle scoring" for eligible client invoices:

- **Gentle Eligible:** Client same-business matches with OPEN INVOICE/PROFORMA documents dated on or
  before the transaction date (within 365 days) receive near-maximum confidence (~1.00) with a
  microscopic preference for earlier invoices
- **Standard:** All other scenarios use linear degradation from 1.0 (same day) to 0.0 (30+ days)
- **Tie-Breaker:** When scores are equal under gentle mode, earlier invoices are preferred

This ensures recurring client payments match to the earliest eligible open invoice.

**Transfer details (SWIFT):**

An incoming foreign transfer keeps its SWIFT details on its fee transaction: the fee is the amount
the payer sent minus the amount the account received, and the description holds the transfer's
remittance information. Fee transactions stay out of the aggregated amount, and feed two signals:

- **Gross amount:** the amount is scored against both the amount received and the amount sent
  (received plus fees), and the better score counts. An invoice for 5,000 matches a transfer that
  arrived as 4,985 with a 15 fee.
- **Reference match:** when the transactions' text names a document's serial number, the overall
  score moves half of the way to 1.0 (`helpers/reference-match.helper.ts`). A serial number counts
  when it has at least 4 significant characters and stands on its own in the text, not inside a
  longer number or a date.

**Payment in another currency:**

A card payment in shekels for an invoice in dollars shares no currency with it, so the currency
component stays 0. The amount is still compared: the transaction amount is converted to the
document's currency at the rate of the transaction date, and scores 0.9 within 1% of the document
amount, falling to 0.5 at 5% and to nothing beyond (`calculateConvertedAmountConfidence`). The
bank's own rate and fees are why it never scores 1.0, and why such a pair is suggested and never
merged automatically.

**Document numbers:**

The serial numbers looked for in the payment text are those of every accounting document of the
charge, not only of the type that gives the charge its amount. A client usually quotes the proforma
it was sent, and the charge may by then hold the invoice too.

### What is suggested

`findMatches` returns the five best candidates, and leaves out two kinds whatever their rank:

- **The other direction.** Money received never matches a document of money owed, and money paid
  never matches a document of money due. A credit invoice counts with its sign flipped, so a
  supplier's credit matches a refund received.
- **Too little in common.** A candidate scoring below `MIN_SUGGESTION_CONFIDENCE` (0.5) shares at
  most a currency and a rough date with the charge. A list of five such candidates under every
  charge teaches the user to stop reading the list.

Each suggestion names what it has in common with the charge (`ChargeMatch.reasons`): the same
amount, the same amount before bank fees, the same amount at the exchange rate, the same business, a
document number in the payment details, close dates, or the other side of a transfer between the
user's own accounts. The app shows them as badges next to the score.

### Which charges take part

A charge's stored `type` is empty for most charges; what a charge is follows from its businesses and
accounts (`getChargeType`). Only common and business-trip charges are matched. A card company's
monthly debit, a bank deposit, a securities trade, a transfer between the user's accounts, a
conversion, a salary and the tax charges never wait for a document, and are neither queued nor
offered as candidates (`helpers/matchable-charges.helper.ts`).

The awaiting-match queue lists, as transaction-based, a charge with transactions and no document at
all, unless it is flagged as needing none. A charge that already holds an invoice or a proforma is
not queued: many suppliers never send a receipt. It is still a candidate for a receipt that arrives
later.

Candidates are picked by the counts the charges list already carries, then by type, before any
transaction or document is loaded: a transaction charge loads only document-only charges and the
other way round (`mayBeDocumentCandidate`, `mayBeTransactionCandidate`).

### Auto-Match Threshold

Charges are automatically matched only when:

- Exactly one match has confidence ≥ 0.95
- Multiple matches ≥ 0.95 result in the charge being skipped

## GraphQL API

### Query: findChargeMatches

Find potential matches for a single unmatched charge.

```graphql
query findChargeMatches($chargeId: UUID!) {
  findChargeMatches(chargeId: $chargeId) {
    matches {
      chargeId
      confidenceScore
      reasons
    }
  }
}
```

**Returns**: Up to 5 matches scoring 0.5 or more, ordered by confidence score (highest first)

### Mutation: autoMatchCharges

Automatically match all unmatched charges above the confidence threshold.

```graphql
mutation autoMatchCharges {
  autoMatchCharges {
    totalMatches
    mergedCharges {
      chargeId
      confidenceScore
    }
    skippedCharges
    errors
  }
}
```

**Returns**: Summary of matches made, skipped charges, and any errors

## Implementation Roadmap

### Step 1: Module Setup (✓ Complete)

- [x] Create module structure
- [x] Define TypeScript types
- [x] Create GraphQL schema
- [x] Set up test infrastructure

### Step 2: Core Logic (To Do)

- [ ] Implement charge classification
- [ ] Implement multi-item aggregation
- [ ] Implement confidence calculation helpers
- [ ] Implement candidate filtering

### Step 3: GraphQL Integration (To Do)

- [ ] Implement findChargeMatches resolver
- [ ] Implement autoMatchCharges resolver
- [ ] Implement providers for data access
- [ ] Add integration tests

### Step 4: UI Integration (To Do)

- [ ] Create ChargeMatchingModal component
- [ ] Create AutoMatchButton component
- [ ] Add to charge detail screens
- [ ] Add to charges list view

## Dependencies

This module depends on:

- `@modules/charges`: For charge data access and merge operations
- `@modules/transactions`: For transaction data access
- `@modules/documents`: For document data access
- `@modules/common`: For error handling and common utilities
- `@modules/financial-entities`: For business name resolution

## Running Tests

```bash
# Run all tests
yarn test

# Run specific test file
yarn test packages/server/src/modules/charges-matcher/__tests__/test-infrastructure.spec.ts

# Run tests in watch mode
yarn test --watch
```

## License

See the main project LICENSE file.
