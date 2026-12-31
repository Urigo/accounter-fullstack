import { gql } from 'graphql-modules';

// The `@requiresAnyRole` role lists below must match REPORT_1214_ROLES (helpers/owner.helper.ts),
// which also gates an explicit `ownerId` by the caller's role in that business.
export default gql`
  extend type Query {
    " The owner's shareholders for a tax year (form 1214 records 1020), in report order. Shareholders are stored per year: a year nothing was saved for gives an empty list "
    shareholders(
      " the company; the request's active business when omitted. An explicit one must be within your read scope, with you as its owner or accountant "
      ownerId: UUID
      " the tax year, 2000 to 2100 "
      year: Int!
    ): [Shareholder!]! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Replaces the owner's shareholders for a tax year with the given list, in that order. The year's stored shareholders that are not in the list are deleted, and every row gets a new ID; the replacement is one transaction. Other years are not touched "
    setShareholders(
      " the company; the request's active business when omitted. An explicit one must be the active business, otherwise the call is refused: switch the active business first "
      ownerId: UUID
      " the tax year, 2000 to 2100 "
      year: Int!
      " the year's complete list, at most 99 rows; an empty list clears the year. ID numbers must be unique within the list, except the two placeholder numbers "
      shareholders: [ShareholderInput!]!
    ): [Shareholder!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Copies the owner's shareholders of one tax year into another year that has none yet. Fails with code SHAREHOLDERS_TARGET_YEAR_NOT_EMPTY when the target year already has shareholders (use setShareholders to replace them). The amounts of the year are not copied: the saved salaries are left null, so the target year's payroll fills them, and so are the other payments, which have to be entered for each year. Everything else is copied. Returns the new rows of the target year, an empty list when the source year has none "
    copyShareholdersFromYear(
      " the company; the request's active business when omitted. An explicit one must be the active business, otherwise the call is refused: switch the active business first "
      ownerId: UUID
      " the tax year to copy from, 2000 to 2100 "
      fromYear: Int!
      " the tax year to copy into, 2000 to 2100; must differ from fromYear "
      toYear: Int!
    ): [Shareholder!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
  }

  " A shareholder of the owner company in a tax year (form 1214 record 1020) "
  type Shareholder {
    " ID of the stored row; it changes whenever the year's list is replaced "
    id: UUID!
    " the tax year the row belongs to "
    year: Int!
    " Israeli ID or company number, zero-padded to 9 digits; 999999964 / 999999998 are shared placeholders "
    idNumber: String!
    " Full name "
    fullName: String!
    " Whether the shareholder is a controlling shareholder "
    isControllingShareholder: Boolean!
    " Rights to dividends, percent (0-100) "
    dividendRightsPercent: Float
    " Voting rights, percent (0-100) "
    votingRightsPercent: Float
    " Other rights, percent (0-100) "
    otherRightsPercent: Float
    " Whether the shareholder is a material shareholder "
    isMaterialShareholder: Boolean
    " Salary of months 1-9 (January to September) of the year as saved for the shareholder, ILS. Null when nothing is saved: the report then uses payrollSalaryMonths1To9 "
    salaryMonths1To9: Float
    " Salary of months 10-12 (October to December) of the year as saved for the shareholder, ILS. Null when nothing is saved: the report then uses payrollSalaryMonths10To12 "
    salaryMonths10To12: Float
    " The shareholder's gross salary (שכר ברוטו) for salary months 1-9 of the year from the worker's payroll salary records, in whole ILS as the form takes it, without employer costs (employer national insurance, pension, severance and training fund) and without imputed benefits. The workers are the one linked to the shareholder's business and those with the shareholder's ID number (all-zero and placeholder IDs are not compared); several are added up, and a worker counted for another shareholder of the year is not counted again. May be negative (a correction month): the report then files nothing for these months and blocks the file until a salary is saved. Null when the shareholder is not a worker or has no salary record in the year "
    payrollSalaryMonths1To9: Float
    " The shareholder's gross salary (שכר ברוטו) for salary months 10-12 of the year from the worker's payroll salary records, in whole ILS as the form takes it, without employer costs and imputed benefits, matched as payrollSalaryMonths1To9 is. Null when the shareholder is not a worker or has no salary record in the year "
    payrollSalaryMonths10To12: Float
    " Other payments to the shareholder, ILS "
    otherPayments: Float
    " ID of the shareholder's own business in the owner's books, when linked "
    businessId: UUID
    " The shareholder's own business in the owner's books, when linked "
    business: Business
  }

  " A shareholder row to store; the list order is the report order (at most 99 rows) "
  input ShareholderInput {
    " Israeli ID or company number, 1-9 digits (zero-padded to 9 on save); 999999964 (not registered in Israel) and 999999998 (public holding) may repeat "
    idNumber: String!
    " Full name, at most 200 characters (trimmed) "
    fullName: String!
    " Whether the shareholder is a controlling shareholder "
    isControllingShareholder: Boolean!
    " Rights to dividends, percent (0-100, at most 4 decimals) "
    dividendRightsPercent: Float
    " Voting rights, percent (0-100, at most 4 decimals) "
    votingRightsPercent: Float
    " Other rights, percent (0-100, at most 4 decimals) "
    otherRightsPercent: Float
    " Whether the shareholder is a material shareholder "
    isMaterialShareholder: Boolean
    " Salary of months 1-9 of the year, ILS. Leave it out to use the gross salary of the shareholder's payroll salary records (Shareholder.payrollSalaryMonths1To9); a value, 0 included, replaces it "
    salaryMonths1To9: Float
    " Salary of months 10-12 of the year, ILS. Leave it out to use the gross salary of the shareholder's payroll salary records (Shareholder.payrollSalaryMonths10To12); a value, 0 included, replaces it "
    salaryMonths10To12: Float
    " Other payments to the shareholder, ILS "
    otherPayments: Float
    " Optional link to the shareholder's own business, which must belong to the owner "
    businessId: UUID
  }
`;
