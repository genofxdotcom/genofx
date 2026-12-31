/**
 * userLinkMap.js — single source of truth for cross-collection user linking.
 *
 * GenofX has 47 RDS tables linked to a user, but they use TWO key types:
 *   - numeric  : the integer users.id
 *   - cognito  : users.cognito_username (= JWT sub)
 *   - owner    : owner_id / created_by (cognito-style string)
 *
 * This map tells the console, for every linkable table:
 *   column  — the FK column holding the user reference
 *   keyType — 'numeric' | 'cognito'  (how to match it to a user)
 *   group   — logical service group for the 360 view
 *   label   — human label
 *   order   — timestamp column for "recent rows" (null = no ordering)
 */

// keyType notes verified from live schema + data sampling (2026-10): the product
// tables store user_id as varchar/text and MIX both forms within the same table —
// some rows hold the numeric users.id (e.g. "5"), others hold the cognito_username
// UUID (JWT sub). Therefore the resolver matches a user's FK column against ALL of
// that user's identifiers (numeric id AND cognito_username). keyType below is
// informational only; resolveUserFilter always matches both.

const USER_LINK_MAP = {
  // ── Billing & Credits ──
  credit_transactions: { column: 'user_id', keyType: 'cognito', group: 'Billing', label: 'Credit Transactions', order: 'created_at' },
  credit_coupons:      { column: 'user_id', keyType: 'cognito', group: 'Billing', label: 'Credit Coupons', order: 'created_at' },
  cost_user_limits:    { column: 'user_id', keyType: 'cognito', group: 'Billing', label: 'Cost Limits', order: null },
  hosting_billing_records: { column: 'user_id', keyType: 'cognito', group: 'Billing', label: 'Hosting Billing', order: 'created_at' },

  // ── AI ──
  ai_projects:    { column: 'user_id', keyType: 'cognito', group: 'AI', label: 'AI Projects', order: 'created_at' },
  ai_skills:      { column: 'user_id', keyType: 'cognito', group: 'AI', label: 'AI Skills', order: 'created_at' },
  ai_usage:       { column: 'user_id', keyType: 'cognito', group: 'AI', label: 'AI Usage', order: null },
  ai_usage_logs:  { column: 'user_id', keyType: 'cognito', group: 'AI', label: 'AI Usage Logs', order: 'created_at' },
  ai_user_settings: { column: 'user_id', keyType: 'cognito', group: 'AI', label: 'AI Settings', order: null },

  // ── Hosting ──
  hosting_apps:         { column: 'user_id', keyType: 'cognito', group: 'Hosting', label: 'Hosting Apps', order: 'created_at' },
  hosting_deploy_queue: { column: 'user_id', keyType: 'cognito', group: 'Hosting', label: 'Deploy Queue', order: 'created_at' },
  hosting_usage:        { column: 'user_id', keyType: 'cognito', group: 'Hosting', label: 'Hosting Usage', order: null },
  custom_domains:       { column: 'user_id', keyType: 'cognito', group: 'Hosting', label: 'Custom Domains', order: 'created_at' },

  // ── Functions & Jobs ──
  user_functions:       { column: 'user_id', keyType: 'cognito', group: 'Functions', label: 'Functions', order: 'created_at' },
  function_invocations: { column: 'user_id', keyType: 'cognito', group: 'Functions', label: 'Invocations', order: 'created_at' },
  user_jobs:            { column: 'user_id', keyType: 'cognito', group: 'Functions', label: 'Jobs', order: 'created_at' },
  job_runs:             { column: 'user_id', keyType: 'cognito', group: 'Functions', label: 'Job Runs', order: 'created_at' },
  run_executions:       { column: 'user_id', keyType: 'cognito', group: 'Functions', label: 'Run Executions', order: 'created_at' },
  user_workflows:       { column: 'user_id', keyType: 'cognito', group: 'Functions', label: 'Workflows', order: 'created_at' },
  workflow_runs:        { column: 'user_id', keyType: 'cognito', group: 'Functions', label: 'Workflow Runs', order: 'created_at' },
  app_schedules:        { column: 'user_id', keyType: 'cognito', group: 'Functions', label: 'Schedules', order: null },

  // ── Pages / Sites ──
  user_sites:       { column: 'user_id', keyType: 'cognito', group: 'Pages', label: 'Sites', order: 'created_at' },
  site_deployments: { column: 'user_id', keyType: 'cognito', group: 'Pages', label: 'Site Deployments', order: 'created_at' },

  // ── Builds ──
  builds:         { column: 'user_id', keyType: 'cognito', group: 'Builds', label: 'Builds', order: 'created_at' },
  build_projects: { column: 'user_id', keyType: 'cognito', group: 'Builds', label: 'Build Projects', order: 'created_at' },

  // ── Email ──

  // ── Storage ──
  bucket_api_keys:        { column: 'user_id', keyType: 'cognito', group: 'Storage', label: 'Bucket API Keys', order: 'created_at' },
  user_storage_snapshots: { column: 'user_id', keyType: 'cognito', group: 'Storage', label: 'Storage Snapshots', order: 'created_at' },
  user_compute_usage:     { column: 'user_id', keyType: 'cognito', group: 'Storage', label: 'Compute Usage', order: null },

  // ── Integrations ──
  github_connections: { column: 'user_id', keyType: 'cognito', group: 'Integrations', label: 'GitHub', order: 'connected_at' },
  gitlab_connections: { column: 'user_id', keyType: 'cognito', group: 'Integrations', label: 'GitLab', order: 'connected_at' },
  user_integrations:  { column: 'user_id', keyType: 'cognito', group: 'Integrations', label: 'Integrations', order: null },

  // ── Advertising ──
  ad_campaigns: { column: 'user_id', keyType: 'cognito', group: 'Advertising', label: 'Ad Campaigns', order: 'created_at' },
  ad_credits:   { column: 'user_id', keyType: 'cognito', group: 'Advertising', label: 'Ad Credits', order: null },
  ad_deposits:  { column: 'user_id', keyType: 'cognito', group: 'Advertising', label: 'Ad Deposits', order: 'created_at' },

  // ── Usage / Activity ──
  service_usage:       { column: 'user_id', keyType: 'cognito', group: 'Activity', label: 'Service Usage', order: 'date' },
  user_changelog_seen: { column: 'user_id', keyType: 'cognito', group: 'Activity', label: 'Changelog Seen', order: null },
  feedbacks:           { column: 'user_id', keyType: 'cognito', group: 'Activity', label: 'Feedback', order: 'created_at' },

  // ── Auth & Sessions (cognito via user_sub) ──
  auth_sessions:       { column: 'user_sub', keyType: 'cognito', group: 'Security', label: 'Sessions', order: 'created_at' },
  auth_2fa_challenges: { column: 'user_sub', keyType: 'cognito', group: 'Security', label: '2FA Challenges', order: 'created_at' },

  // ── Workspaces / Collaboration (owner/created_by) ──
  workspaces:          { column: 'owner_id', keyType: 'cognito', group: 'Collaboration', label: 'Owned Workspaces', order: 'created_at' },
  workspace_members:   { column: 'user_id', keyType: 'cognito', group: 'Collaboration', label: 'Workspace Memberships', order: null },
  conversations:       { column: 'created_by', keyType: 'cognito', group: 'Collaboration', label: 'Conversations', order: 'created_at' },
  conversation_members:{ column: 'user_id', keyType: 'cognito', group: 'Collaboration', label: 'Conversation Members', order: null },
  account_invites:     { column: 'owner_id', keyType: 'cognito', group: 'Collaboration', label: 'Account Invites', order: 'created_at' },
  account_shared_access:{ column: 'owner_id', keyType: 'cognito', group: 'Collaboration', label: 'Shared Access', order: 'created_at' },
};

// Ordered list of logical groups for the 360 UI.
const GROUP_ORDER = [
  'Billing', 'AI', 'Hosting', 'Functions', 'Pages', 'Builds',
  'Storage', 'Integrations', 'Advertising', 'Activity', 'Security', 'Collaboration',
];

module.exports = { USER_LINK_MAP, GROUP_ORDER };
