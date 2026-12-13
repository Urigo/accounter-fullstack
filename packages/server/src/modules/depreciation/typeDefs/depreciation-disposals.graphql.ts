import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " assets activated on or before the date that have an amount and still have cost on the books, including assets that are not depreciated (0% categories). Covers the request's business, ordered by activation date; not paginated. For the yearly depreciation figures use depreciationReport "
    depreciationRecords(
      " the date to look at (YYYY-MM-DD): disposals and cost refunds dated after it are not counted "
      activeOn: TimelessDate!
    ): [DepreciationRecord!]! @requiresAuth
    " computes a disposal without saving it: the gain or loss, the depreciation removed and what is left of the asset. Runs the same checks as insertDepreciationDisposal and returns a CommonError listing what is wrong "
    previewDepreciationDisposal(
      input: InsertDepreciationDisposalInput!
    ): PreviewDepreciationDisposalResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Records that a depreciated asset, or part of it, left the books (a sale or a write-off), or that part of its cost was refunded by the supplier. The asset must have an amount, the date must not be in the ledger-locked period, and the disposed cost cannot exceed what is left of the asset; a rule that fails comes back as a CommonError listing the reasons. Sends the linked charge back for accountant review. Use previewDepreciationDisposal first to see the figures "
    insertDepreciationDisposal(
      input: InsertDepreciationDisposalInput!
    ): InsertDepreciationDisposalResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Changes a disposal or cost refund. A field left out keeps its stored value; the result is checked by the same rules as insertDepreciationDisposal and a failure comes back as a CommonError. A disposal dated in the ledger-locked period cannot be changed. Sends the linked charges, old and new, back for accountant review "
    updateDepreciationDisposal(
      input: UpdateDepreciationDisposalInput!
    ): UpdateDepreciationDisposalResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Deletes a disposal or cost refund, putting the cost back on the asset. Returns false when no disposal has that ID, and fails when the disposal is dated in the ledger-locked period. Sends the linked charge back for accountant review "
    deleteDepreciationDisposal(" the disposal's ID " id: UUID!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
  }

  extend type DepreciationRecord {
    " the asset's sales, write-offs and cost refunds, of all years "
    disposals: [DepreciationDisposal!]!
    " cost still on the books after all disposals and cost refunds "
    remainingCost: FinancialAmount!
  }

  extend type CommonCharge {
    " disposals of depreciated assets this charge carries the money for "
    depreciationDisposals: [DepreciationDisposal!]!
  }

  extend type ChargeMetadata {
    " how many disposals of depreciated assets the charge carries the money for "
    depreciationDisposalsCount: Int!
  }

  " how an asset (or part of it) left the books, or how its cost was corrected "
  enum DepreciationDisposalType {
    " sold "
    SALE
    " part of the cost was refunded by the supplier: a correction to the cost, not a sale. It has no proceeds and no gain or loss; the depreciation it reverses is a depreciation correction (ordinary income) "
    COST_REFUND
    " scrapped, lost or stolen, with no proceeds "
    WRITE_OFF
  }

  " how a cost refund corrects the asset "
  enum DepreciationRefundMode {
    " the refund corrects the original price: the cost is reduced from activation. Years before the refund year stay as filed; the refund year reverses the depreciation booked on the refunded part (the recapture) and depreciates the corrected cost "
    FROM_ACTIVATION
    " a later rebate: the cost drops on the refund date and the accumulated depreciation stays, so the book value drops by the refund; only a refund above the book value gives income (the excess) "
    FROM_REFUND_DATE
  }

  " a disposal of a depreciated asset "
  type DepreciationDisposal {
    id: UUID!
    " the asset that was disposed of or refunded "
    depreciationRecord: DepreciationRecord!
    " the charge carrying the sale or refund; null for a write-off booked by the yearly depreciation charge "
    charge: Charge
    type: DepreciationDisposalType!
    " how a cost refund corrects the asset; null for a sale or write-off "
    refundMode: DepreciationRefundMode
    " the day of the sale, write-off or refund (YYYY-MM-DD) "
    disposalDate: TimelessDate!
    " part of the asset cost that leaves the books (the refunded amount for a cost refund), excluding VAT, in the local currency "
    disposedCost: FinancialAmount!
    " a cost refund of an asset recorded in a foreign currency, as entered in that currency; null otherwise "
    originalAmount: FinancialAmount
    " the rate originalAmount was converted to the local currency at; null when there is no originalAmount "
    exchangeRate: Float
    " consideration for a sale, excluding VAT; 0 for a write-off and a cost refund "
    proceeds: FinancialAmount!
    " free-text note "
    description: String
    " depreciation accumulated on the disposed part up to the disposal date; for a cost refund, the depreciation it reverses (the depreciation correction) "
    accumulatedDepreciation: FinancialAmount!
    " disposed cost minus accumulated depreciation "
    netBookValue: FinancialAmount!
    " proceeds minus net book value: positive is a gain, negative a loss; 0 for a cost refund "
    gainLoss: FinancialAmount!
    " cost removed by a cost refund; 0 for a sale or write-off "
    costReduction: FinancialAmount!
    " depreciation reversed by a cost refund, booked as ordinary income (the recapture, or the excess over book value); 0 for a sale or write-off "
    depreciationCorrection: FinancialAmount!
  }

  " computed values of a disposal or cost refund, in the local currency; the fields mean the same as on DepreciationDisposal "
  type DepreciationDisposalComputation {
    " the cost that leaves the books "
    disposedCost: FinancialAmount!
    " the rate a cost refund entered in the asset's currency is converted at; null otherwise "
    exchangeRate: Float
    " consideration for a sale; 0 for a write-off and a cost refund "
    proceeds: FinancialAmount!
    " depreciation accumulated on the disposed part up to the disposal date "
    accumulatedDepreciation: FinancialAmount!
    " disposed cost minus accumulated depreciation "
    netBookValue: FinancialAmount!
    " proceeds minus net book value: positive is a gain, negative a loss; 0 for a cost refund "
    gainLoss: FinancialAmount!
    " cost removed by a cost refund; 0 for a sale or write-off "
    costReduction: FinancialAmount!
    " depreciation reversed by a cost refund, booked as ordinary income; 0 for a sale or write-off "
    depreciationCorrection: FinancialAmount!
    " the asset's cost at the end of the event's year, after the event (its new cost) "
    remainingCost: FinancialAmount!
    " the asset's net book value at the end of the event's year, after the event "
    remainingBookValue: FinancialAmount!
  }

  " input variables for insertDepreciationDisposal "
  input InsertDepreciationDisposalInput {
    " the asset: a depreciation record of the request's business "
    depreciationRecordId: UUID!
    " the charge that carries the sale proceeds or the refund: required for a SALE and a COST_REFUND, and it must belong to the same business. Left out for a write-off "
    chargeId: UUID
    " whether it is a sale, a write-off or a cost refund "
    type: DepreciationDisposalType!
    " COST_REFUND only; defaults to FROM_ACTIVATION "
    refundMode: DepreciationRefundMode
    " the day of the sale, write-off or refund (YYYY-MM-DD); not in the ledger-locked period "
    disposalDate: TimelessDate!
    " the cost that leaves the books, in the local currency; for COST_REFUND, the refunded amount. Required, except for a COST_REFUND of an asset recorded in a foreign currency, which takes originalAmount instead "
    disposedCost: Float
    " COST_REFUND of an asset recorded in a foreign currency only, and required for it: the refunded amount in the asset's currency. It is converted at the asset's cost-basis rate (FROM_ACTIVATION) or at the refund charge's rate (FROM_REFUND_DATE) "
    originalAmount: Float
    " SALE only; a WRITE_OFF or COST_REFUND has no proceeds "
    proceeds: Float
    " free-text note "
    description: String
  }

  " input variables for updateDepreciationDisposal "
  input UpdateDepreciationDisposalInput {
    " the disposal to change "
    id: UUID!
    " pass null to unlink the charge "
    chargeId: UUID
    " the new type; left out or null keeps it "
    type: DepreciationDisposalType
    " COST_REFUND only; when left out, a cost refund keeps its mode (FROM_ACTIVATION when it becomes one) "
    refundMode: DepreciationRefundMode
    " the new date (YYYY-MM-DD); left out or null keeps it "
    disposalDate: TimelessDate
    " the local cost; not for a COST_REFUND of an asset recorded in a foreign currency "
    disposedCost: Float
    " the refunded amount in the asset's currency, for a COST_REFUND of an asset recorded in a foreign currency; when left out, it is kept "
    originalAmount: Float
    " SALE only; when left out, a sale keeps its proceeds "
    proceeds: Float
    " pass null to clear it "
    description: String
  }

  " result type for insertDepreciationDisposal "
  union InsertDepreciationDisposalResult = DepreciationDisposal | CommonError

  " result type for updateDepreciationDisposal "
  union UpdateDepreciationDisposalResult = DepreciationDisposal | CommonError

  " result type for previewDepreciationDisposal "
  union PreviewDepreciationDisposalResult = DepreciationDisposalComputation | CommonError
`;
