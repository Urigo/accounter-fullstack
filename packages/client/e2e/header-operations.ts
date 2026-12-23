/**
 * The header's and sidebar's own reads: counts and badges. The app sends them once the page's
 * requests are done and the browser is idle (`useAfterPageLoad`), so they can land at any point
 * of a test, and are not part of what a page loads. The tests and the load benchmark share this
 * list.
 */
export const HEADER_OPERATIONS: ReadonlySet<string> = new Set([
  'HeaderAttentionCount',
  'HeaderSyncStatus',
  'HeaderReceiptsToIssueCount',
  'DiscussionOpenIssues',
  'ProvidersInUse',
  'NewAgentFeedbackCount',
  'MyMemberships',
]);
