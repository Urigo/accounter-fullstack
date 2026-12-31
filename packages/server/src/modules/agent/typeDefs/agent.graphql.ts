import { gql } from 'graphql-modules';

export default gql`
  " Marks a mutation as available to AI agents (requests that declare themselves with the X-Agent-Client header, such as the MCP server). A mutation without it is refused for those requests; other callers are not affected. Queries need no marker: an agent reads what its user may read, apart from the queries and fields the server closes to agents "
  directive @agent(
    " Removes records, or data the API cannot put back: a delete, a merge, an irreversible lock, close or issue. For an agent request the server does not apply it the first time: it returns a preview (see @dryRun) and a confirmation token, and applies the same operation when it is sent again with the token in the X-Agent-Confirm header. A plain overwrite of a field or a list is not marked; preview it with @dryRun when unsure "
    destructive: Boolean! = false
    " Has effects outside the request's database transaction: a call to another system (invoicing provider, file storage, OCR, email) or a write on a separate connection. It cannot be previewed with @dryRun or made part of an @atomic operation "
    external: Boolean! = false
  ) on FIELD_DEFINITION

  " Runs the mutation and returns its result, then rolls every database change back. Nothing is saved. The result shows what the mutation would return, read inside the same transaction. Refused for a mutation marked @agent(external: true) and for any mutation not marked @agent "
  directive @dryRun on MUTATION

  " Makes the whole mutation operation all-or-nothing: if any root field fails, or returns an error result such as CommonError, every database change of the operation is rolled back. Refused for a mutation marked @agent(external: true) and for any mutation not marked @agent "
  directive @atomic on MUTATION

  " what an agent is reporting about Accounter's API "
  enum AgentFeedbackKind {
    " something returned a wrong result or an error it should not have "
    BUG
    " a field, filter, mutation or report the task needed and the API does not have "
    MISSING_CAPABILITY
    " a description, name, error message or result shape that led the agent the wrong way "
    CONFUSING
    " a task that took too many calls or returned too much data "
    INEFFICIENT
    " any other suggestion "
    IDEA
    " something that worked well and should stay as it is "
    PRAISE
  }

  " triage state of a piece of agent feedback "
  enum AgentFeedbackStatus {
    NEW
    ACKNOWLEDGED
    DONE
    DISMISSED
  }

  " feedback an agent sends about Accounter's API. Never include financial or personal data "
  input AgentFeedbackInput {
    kind: AgentFeedbackKind!
    " one sentence saying what should change "
    summary: String!
    " what was attempted, what happened and what would have helped "
    details: String
    " what the feedback is about: a schema coordinate (Query.allCharges), an operation name or a tool name "
    subject: String
    " the agent's model or client name, when known "
    agentName: String
  }

  " one piece of feedback sent by an agent "
  type AgentFeedback {
    id: UUID!
    " the business the feedback was sent for: the one the agent's request wrote to "
    businessId: UUID!
    kind: AgentFeedbackKind!
    summary: String!
    details: String
    subject: String
    agentName: String
    status: AgentFeedbackStatus!
    createdAt: DateTime!
  }

  extend type Query {
    " Feedback agents have sent for the businesses this request reads, newest first: everything sent on behalf of those businesses, by any of their users or API keys. No caller sees across businesses: a platform operator (super admin) also gets only the businesses they belong to. For people to read: a request that declares an agent client is refused, so that what one agent wrote does not reach another as instructions. limit is kept between 1 and 200 "
    agentFeedback(status: AgentFeedbackStatus, limit: Int = 50): [AgentFeedback!]! @requiresAuth
  }

  extend type Mutation {
    " Send a suggestion, a bug report or a note about a missing capability to the Accounter team. Agents should call it whenever a task was harder than it should have been "
    submitAgentFeedback(input: AgentFeedbackInput!): AgentFeedback! @requiresAuth @agent
    " Set the triage state of a piece of agent feedback. Platform operators (super admins) only, and only for feedback of the business the request writes to. For feedback of another business the caller belongs to, send X-Business-Scope with that business alone "
    setAgentFeedbackStatus(id: UUID!, status: AgentFeedbackStatus!): AgentFeedback! @requiresAuth
  }
`;
