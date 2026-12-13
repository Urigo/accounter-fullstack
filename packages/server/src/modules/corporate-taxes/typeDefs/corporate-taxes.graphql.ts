import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The corporate tax rate in force for the business the request acts on at a date: the latest stored rate that took effect on or before it. Fails with Corporate tax not found when no rate is stored for that date or earlier. "
    corporateTaxByDate(
      " the day to read the rate for (YYYY-MM-DD) "
      date: TimelessDate!
    ): CorporateTax! @requiresAuth
  }

  " Corporate tax variables "
  type CorporateTax {
    " opaque id built from the business id and the effective date "
    id: ID!
    " id of the business the rate applies to "
    corporateId: UUID!
    " the day the rate takes effect "
    date: TimelessDate!
    " the corporate tax rate in percent: 23 means 23 percent "
    taxRate: Float!
  }
`;
