import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The PCN874 file of a business for one month: the detailed monthly VAT report (דוח מע''מ מפורט) filed with the Israeli VAT authority, generated from the same documents as vatReport. Fails when the business has no VAT number, or when a VAT document of the month lacks an amount, currency or date. For the records behind the file use vatReport; for several months and the saved versions use pcnByDate "
    pcnFile(
      " any day of the month to report (YYYY-MM-DD) "
      monthDate: TimelessDate!
      " the reporting business: one of your own businesses, which must have a VAT number "
      financialEntityId: UUID!
      " ignored "
      options: PCNOptionsInput
    ): PCNFileResult! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " The PCN874 (monthly VAT) files of a business for every month of a range, each generated now and compared with the file saved for that month. The first time a month with records is requested, its generated file is saved as the month's baseline; later, diffContent shows the saved file when the books no longer produce it. Months are returned in no fixed order. Fails for the whole range when one month cannot be generated "
    pcnByDate(
      " the reporting business; the request's business when omitted "
      businessId: UUID
      " any day of the first month (YYYY-MM-DD) "
      fromMonthDate: TimelessDate!
      " any day of the last month, which is included "
      toMonthDate: TimelessDate!
    ): [Pcn874Records!]! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Overwrites the saved PCN874 file of a business and month (the baseline pcnByDate compares against) with the given text. Returns true also when no file is saved for that business and month, in which case nothing changes; it never creates one. Any failure, including invalid content, is reported as 'Error updating report for month ...' "
    updatePcn874(
      " the business the saved file belongs to. Required in practice: when omitted no file matches and nothing is updated "
      businessId: UUID
      " any day of the file's month (YYYY-MM-DD) "
      monthDate: TimelessDate!
      " the whole PCN874 file text; it must pass the PCN874 format validation "
      content: String!
    ): Boolean! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
  }

  " config options for generatePCN; not used by pcnFile "
  input PCNOptionsInput {
    " ignored: the file is always generated in non-strict mode "
    strict: Boolean
  }

  " a generated PCN874 file "
  type PCNFileResult {
    " the text of the file "
    reportContent: String!
    " suggested file name: pcn874_<VAT number>_<YYYYMM>.txt "
    fileName: String!
    # rawData: PCNFileRawData
  }

  " the PCN874 file of one business and month, with the saved version when it differs "
  type Pcn874Records {
    id: ID!
    " the reporting business "
    business: Business!
    " first day of the month "
    date: TimelessDate!
    " the file as generated now from the current documents "
    content: String!
    " the file saved for the month, when it differs from content; null when they match or nothing was saved before "
    diffContent: String
  }

  " entry type of a PCN874 record: S1 to I are sales (output VAT), T to C are inputs (input VAT) "
  enum Pcn874RecordType {
    " regular sale to an identified customer "
    S1
    " zero-rated or exempt sale to an identified customer, not export "
    S2
    " sale to an unidentified (private) customer "
    L1
    " zero-rated or exempt sale to an unidentified customer "
    L2
    " sale by self invoice "
    M
    " export sale "
    Y
    " sale to a Palestinian Authority customer "
    I
    " regular input from an Israeli supplier "
    T
    " petty cash input "
    K
    " import, from an overseas supplier "
    R
    " input from a Palestinian Authority supplier "
    P
    " input by a single document by law, such as an import entry or a bank document "
    H
    " input by self invoice "
    C
  }
`;
