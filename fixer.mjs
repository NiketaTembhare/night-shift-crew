import { execSync, spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export function runFixer({ issue, targetRepoPath, dryRun, geminiApiKey }) {
  const issueKeySafe = issue.key.toLowerCase().replace(/[^a-z0-9]/g, '-');
  const branchName = `night-shift/${issueKeySafe}`;

  console.log(`[Fixer] Creating branch ${branchName} in ${targetRepoPath}`);
  
  try {
    execSync('git checkout main || git checkout master', { cwd: targetRepoPath, stdio: 'pipe' });
    execSync(`git checkout -b ${branchName}`, { cwd: targetRepoPath, stdio: 'pipe' });
  } catch (err) {
    // If branch already exists, checkout or reset
    try {
      execSync(`git checkout ${branchName}`, { cwd: targetRepoPath, stdio: 'pipe' });
    } catch (e) {
      throw new Error(`Failed to create/checkout branch ${branchName}: ${err.message}`);
    }
  }

  const prompt = `Fix the SonarQube issue in this repository.
Issue Key: ${issue.key}
Rule: ${issue.rule}
Type: ${issue.type}
Severity: ${issue.severity}
Message: ${issue.message}
File: ${issue.component}
Line: ${issue.line}

Instructions: Modify ONLY this issue and file. Keep changes minimal, safe, and correct. Do not touch other files.`;

  console.log(`[Fixer] Running Tirion headlessly for issue ${issue.key}`);
  
  const env = { ...process.env };
  if (geminiApiKey) {
    env.GEMINI_API_KEY = geminiApiKey;
  }

  const tirionResult = spawnSync('tirion', ['--prompt', prompt], {
    cwd: targetRepoPath,
    env,
    encoding: 'utf8',
    timeout: 300_000
  });

  if (tirionResult.status !== 0) {
    console.warn(`[Fixer] Tirion exited with status ${tirionResult.status}: ${tirionResult.stderr}`);
  }

  // Check git diff --stat
  const diffStat = execSync('git diff --stat', { cwd: targetRepoPath, encoding: 'utf8' });
  console.log(`[Fixer] Git diff stat:\n${diffStat}`);

  // Count files changed
  const lines = diffStat.trim().split('\n');
  let filesChangedCount = 0;
  if (lines.length > 0 && lines[lines.length - 1].includes('changed')) {
    const summaryLine = lines[lines.length - 1];
    const match = summaryLine.match(/(\d+) files? changed/);
    if (match) {
      filesChangedCount = parseInt(match[1], 10);
    }
  }

  if (filesChangedCount > 3) {
    console.warn(`[Fixer] Refusing fix: touched ${filesChangedCount} files (limit is 3). Resetting branch.`);
    execSync('git reset --hard HEAD', { cwd: targetRepoPath, stdio: 'pipe' });
    execSync('git checkout main || git checkout master', { cwd: targetRepoPath, stdio: 'pipe' });
    return { success: false, reason: `Touched ${filesChangedCount} files, exceeding limit of 3.` };
  }

  return { success: true, branchName, diffStat };
}
