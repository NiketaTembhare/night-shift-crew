import test from 'node:test';
import assert from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runAgentTeam } from './index.mjs';

test('Agent team workflow runs successfully with mock fetch issues and produces morning report and execution logs', async () => {
  const mockFetchIssues = (repositoryKey) => ({
    repositoryKey,
    issues: [
      { key: 'ISSUE-1', rule: 'typescript:S1186', severity: 'MAJOR', message: 'Add a nested block to this empty function.', component: 'src/index.ts', line: 10, type: 'CODE_SMELL' },
      { key: 'ISSUE-2', rule: 'typescript:S3776', severity: 'CRITICAL', message: 'Cognitive Complexity of functions should not be too high.', component: 'src/complex.ts', line: 42, type: 'BUG' },
      { key: 'ISSUE-3', rule: 'typescript:S1481', severity: 'MINOR', message: "Unused local variable 'foo'.", component: 'src/utils.ts', line: 5, type: 'CODE_SMELL' }
    ]
  });

  const result = await runAgentTeam({ mockFetchIssues });
  assert.equal(result.status, 'succeeded');

  const runsDir = join(process.cwd(), 'runs');
  const reportPath = join(runsDir, 'morning-report.md');
  const logPath = join(runsDir, 'execution.log');

  assert.equal(existsSync(reportPath), true);
  assert.equal(existsSync(logPath), true);

  const reportContent = readFileSync(reportPath, 'utf8');
  assert.match(reportContent, /Morning Report: SonarQube Analysis/);
  assert.match(reportContent, /ISSUE-1/);
  assert.match(reportContent, /ISSUE-3/);

  const logContent = readFileSync(logPath, 'utf8');
  assert.match(logContent, /fetch_sonarqube_issues/);
  assert.match(logContent, /analyze_issue_safety/);
  assert.match(logContent, /write_morning_report/);
});
