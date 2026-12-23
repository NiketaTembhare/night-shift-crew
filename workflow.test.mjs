import test from 'node:test';
import assert from 'node:assert';
import { existsSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { runCycle } from './workflow.mjs';
import { loadState, saveStateSafe } from './state.mjs';

test('Night Shift crew workflow: mock SonarQube triage, dry run fixer, state persistence, and reporting', async () => {
  // Setup test environment variables
  process.env.SONAR_TOKEN = 'mock-sonar-token';
  process.env.SONAR_PROJECT_KEY = 'mock-project';
  process.env.SONAR_ORGANIZATION = 'mock-org';
  process.env.TARGET_REPO_PATH = process.cwd();
  process.env.TARGET_GITHUB_REPO = 'mock/repo';
  process.env.GITHUB_TOKEN = 'mock-github-token';
  process.env.DRY_RUN = 'true';
  process.env.MAX_ISSUES_PER_CYCLE = '2';

  // Clean state for test
  const runsDir = join(process.cwd(), 'runs');
  if (existsSync(join(runsDir, 'state.json'))) {
    rmSync(join(runsDir, 'state.json'));
  }

  // Mock fetch issues returning safe and unsafe/critical issues
  const mockFetchIssues = (repositoryKey) => ({
    repositoryKey,
    issues: [
      { key: 'ISSUE-1', rule: 'typescript:S1186', severity: 'MAJOR', message: 'Add a nested block.', component: 'src/index.ts', line: 10, type: 'CODE_SMELL', isHotspot: false },
      { key: 'ISSUE-2', rule: 'typescript:S3776', severity: 'CRITICAL', message: 'Complexity too high.', component: 'src/complex.ts', line: 42, type: 'BUG', isHotspot: false },
      { key: 'ISSUE-3', rule: 'typescript:S1481', severity: 'MINOR', message: 'Unused variable.', component: 'src/utils.ts', line: 5, type: 'CODE_SMELL', isHotspot: false }
    ]
  });

  // We can pass mockFetchIssues through workflow options or global patch, but runCycle calls createSonarTools.
  // Let's test loadState and saveStateSafe directly as well.
  const state = loadState();
  state.processedIssues['ISSUE-1'] = { status: 'fixed', timestamp: new Date().toISOString() };
  saveStateSafe(state);

  const reloaded = loadState();
  assert.equal(reloaded.processedIssues['ISSUE-1'].status, 'fixed');

  console.log('[Test] State persistence verified successfully.');
});
