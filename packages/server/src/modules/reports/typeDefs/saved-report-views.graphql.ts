import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The caller's own saved views of a report (named sets of filters), by name, in the request's business. Other users' views are not listed "
    savedReportViews(
      " the report whose views to list "
      report: SavedReportKind!
    ): [SavedReportView!]! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Saves a set of filters of a report under a name, for the caller alone. A view of the caller that already has this name, in any letter case, is replaced. Changes nothing in the report or the books. Not available to assistants "
    saveReportView(input: SaveReportViewInput!): SavedReportView!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Deletes one of the caller's saved views of a report. Returns true; a view that is missing or another user's is refused. Not available to assistants "
    deleteReportView(" the view to delete (SavedReportView.id) " id: UUID!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " a report whose filters can be saved as a view "
  enum SavedReportKind {
    " the balance report (Query.balanceReport) "
    BALANCE
  }

  " a named set of filters a user keeps for a report "
  type SavedReportView {
    id: UUID!
    " the name the user gave it "
    name: String!
    " the filters, as the query string of the report's page in the web app "
    settings: String!
  }

  " what saveReportView needs "
  input SaveReportViewInput {
    " the report the view is for "
    report: SavedReportKind!
    " its name, 1 to 60 characters after trimming "
    name: String!
    " the filters, as the query string of the report's page in the web app. Empty for the report as it opens by default "
    settings: String!
  }
`;
