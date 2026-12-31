import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Looks an Israeli company, non-profit (58…) or partnership (53…, 54…, 55…) up by its registration number, in the registries that the Ministry of Justice publishes on data.gov.il and renews every day; answers are cached for one hour. Null when no registry lists the number, as with every sole proprietor. Read-only: use it to prefill or verify the name, address and status of a business; it does not create one. "
    israeliCorporation(
      " registration number, 9 digits; spaces and dashes are ignored "
      corporationNumber: String!
    ): IsraeliCorporation @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " which Israeli registry the record came from "
  enum IsraeliCorporationKind {
    COMPANY
    NON_PROFIT
    PARTNERSHIP
  }

  " a company, non-profit or partnership as listed in an Israeli registry (values in Hebrew) "
  type IsraeliCorporation {
    " registration number (ח.פ. / מספר עמותה / מספר שותפות) "
    id: ID!
    " which registry the record came from "
    kind: IsraeliCorporationKind!
    " Hebrew name "
    name: String!
    " name in English, when the registry has one "
    englishName: String
    " e.g. פעילה (active); an active non-profit is רשומה (registered) "
    status: String
    " the registry's finer status under status, when there is one "
    subStatus: String
    " e.g. ישראלית (Israeli); for a non-profit, its field of activity "
    corporationType: String
    " e.g. חברה פרטית (private company) "
    contactType: String
    " e.g. מוגבלת (limited) "
    limitType: String
    " the stated purpose, as listed in the registry "
    purpose: String
    " date of registration "
    registrationDate: TimelessDate
    " year of the last annual report filed; for a non-profit, of its last financial report "
    lastAnnualReport: Int
    " true for a government company; false when the registry does not say "
    isGovernmental: Boolean!
    " the registry's violating-company marking, when there is one "
    violations: String
    " registered address; null when the registry has none "
    address: IsraeliCorporationAddress
  }

  " registered address of an Israeli company, non-profit or partnership "
  type IsraeliCorporationAddress {
    street: String
    houseNumber: String
    city: String
    zipCode: String
    country: String
  }
`;
