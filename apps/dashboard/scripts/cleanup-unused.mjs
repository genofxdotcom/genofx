/**
 * cleanup-unused.mjs — Removes discontinued feature files from frontend/src
 * Run: node scripts/cleanup-unused.mjs [--dry-run]
 */
import { rmSync, existsSync } from 'fs';
import { join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(__dirname, '../src');
const DRY = process.argv.includes('--dry-run');

const REMOVE = [
  // Frame builder — discontinued
  'components/frame-builder',
  'pages/FramesList.tsx',
  'pages/FramesDiagnostic.tsx',
  'pages/FramesFreshStart.tsx',
  'services/framesApi.ts',
  'services/framesService.ts',
  'services/pluginProjectApi.ts',
  // Discontinued app pages
  'pages/apps/ApiApp.tsx',
  'pages/apps/TemplatesApp.tsx',
  'pages/apps/PagesApp.tsx',
  'pages/apps/NotificationsApp.tsx',
  'pages/apps/WebhooksApp.tsx',
  'pages/apps/ReportsApp.tsx',
  'pages/apps/AppStore.tsx',
  'pages/apps/Collaboration.tsx',
  'pages/apps/InstallConsentPage.tsx',
  // Discontinued plugin pages
  'pages/plugins/ConnectorsHub.tsx',
  'pages/plugins/AuditLog.tsx',
  'pages/plugins/Drive.tsx',
  'pages/plugins/Database',
  'pages/plugins/Email',
  'pages/plugins/FormFlow',
  'pages/plugins/DataFlow',
  'pages/plugins/Marketing',
  'pages/plugins/Whiteboard',
  'pages/plugins/Calendar',
  'pages/plugins/Kanban.tsx',
  'pages/plugins/Gallery.tsx',
  'pages/plugins/TableView.tsx',
  'pages/plugins/Timeline.tsx',
  'pages/plugins/DatabaseAnalytics.tsx',
  'pages/plugins/ExternalConnector.tsx',
  'pages/plugins/CalendarDatabase.tsx',
  // Community — removed
  'pages/CommunityProfile.tsx',
  'pages/CommunityPostPage.tsx',
  'pages/CommunityNotifications.tsx',
  'pages/CommunityBookmarks.tsx',
  'pages/GroupPage.tsx',
  'pages/PeoplePage.tsx',
  'pages/HashtagSearchPage.tsx',
  'pages/TagSearchPage.tsx',
  'components/community',
  'services/communityApi.ts',
  'hooks/useCommunity.ts',
  // Other discontinued
  'pages/WorkflowEditor.tsx',
  'pages/CLIOAuthPage.tsx',
  'pages/PublicFormPage.tsx',
  'components/apps/AppGuard.tsx',
  'components/apps/AppInstallFlow.tsx',
  'components/marketplace/AppStoreDetail.tsx',
  'components/publisher',
];

let removed = 0, skipped = 0;

for (const rel of REMOVE) {
  const full = join(SRC, rel);
  if (!existsSync(full)) { skipped++; continue; }
  if (DRY) {
    console.log(`[dry] would remove: ${rel}`);
  } else {
    rmSync(full, { recursive: true, force: true });
    console.log(`✅ removed: ${rel}`);
    removed++;
  }
}

console.log(`\nDone. Removed: ${removed}, already gone: ${skipped}`);
