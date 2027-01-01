/**
 * The header's and sidebar's own reads: counts, badges and which links to show. The app sends them
 * once the page's requests are done and the browser is idle (`useAfterPageLoad`), so they can land
 * at any point of a test, and are not part of what a page loads. The tests and the load benchmark
 * share this list.
 */
export const HEADER_OPERATIONS: ReadonlySet<string> = new Set([
  'AttentionBadgeQuery',
  'SyncStatusQuery',
  'UseHeaderTasksQuery',
  'UseOpenIssuesCountQuery',
  'UseAgentFeedbackCountQuery',
  'UseMyMembershipsQuery',
  // The same reads as earlier builds sent them. The benchmark compares such a build with a newer
  // one, and must leave the header out of both.
  'UseDocumentsToIssueQuery',
  'ReceiptsToIssueBadgeQuery',
  'HeaderAttentionCount',
  'HeaderSyncStatus',
  'HeaderReceiptsToIssueCount',
  'DiscussionOpenIssues',
  'NewAgentFeedbackCount',
  'MyMemberships',
]);
