import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Looks a business up by its registration number in the Israeli registries: companies in the Corporations Authority registry, non-profits (58…) and partnerships (55…/53…) in the Ministry of Justice open-data registries. Live call, answers cached for one hour. Null when the number is not 9 digits or the registry does not list it. Read-only: use it to prefill or verify the name, address and status of a business; it does not create one. "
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
    " e.g. פעילה (active) "
    status: String
    " the registry's finer status under status, when there is one "
    subStatus: String
    " e.g. ישראלית (Israeli) "
    corporationType: String
    " e.g. חברה (company) "
    contactType: String
    " e.g. מוגבלת (limited) "
    limitType: String
    " the company's stated purpose, as listed in the registry "
    purpose: String
    " date the company was registered "
    registrationDate: TimelessDate
    " year of the last annual report filed "
    lastAnnualReport: Int
    " true for a government company; false when the registry does not say "
    isGovernmental: Boolean!
    " the registry's violating-company marking, when there is one "
    violations: String
    " registered address; null when the registry has none "
    address: IsraeliCorporationAddress
  }

  " registered address of an Israeli company "
  type IsraeliCorporationAddress {
    street: String
    houseNumber: String
    city: String
    zipCode: String
    country: String
  }
`;
