import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const runsDir = join(process.cwd(), 'runs');

export function logExecution(step, details) {
  mkdirSync(runsDir, { recursive: true });
  const timestamp = new Date().toISOString();
  const logLine = JSON.stringify({ timestamp, step, details }) + '\n';
  writeFileSync(join(runsDir, 'execution.log'), logLine, { flag: 'a' });
}

export function writeMorningReport(results) {
  mkdirSync(runsDir, { recursive: true });
  const timestamp = new Date().toISOString();
  
  const fixed = results.filter(r => r.status === 'fixed');
  const skipped = results.filter(r => r.status === 'skipped');
  const failed = results.filter(r => r.status === 'failed');

  const reportContent = `# Morning Report: Night Shift SonarQube Crew

Generated at: ${timestamp}

## Fixed Items (${fixed.length})
${fixed.length === 0 ? 'None' : fixed.map(i => `- **${i.key}** (${i.rule}): ${i.message} [PR #${i.prNumber}](${i.prUrl || '#'}) - Gate: ${i.qualityGateStatus}`).join('\n')}

## Skipped Items (${skipped.length})
${skipped.length === 0 ? 'None' : skipped.map(i => `- **${i.key}** (${i.rule}): ${i.message} - Reason: ${i.reason}`).join('\n')}

## Failed Items (${failed.length})
${failed.length === 0 ? 'None' : failed.map(i => `- **${i.key}** (${i.rule}): ${i.message} - Error: ${i.error}`).join('\n')}
`;

  writeFileSync(join(runsDir, 'morning-report.md'), reportContent, 'utf8');
}
