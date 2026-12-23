import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export function validateConfig() {
  const required = [
    'SONAR_TOKEN',
    'SONAR_PROJECT_KEY',
    'SONAR_ORGANIZATION',
    'TARGET_REPO_PATH',
    'TARGET_GITHUB_REPO',
    'GITHUB_TOKEN'
  ];

  const missing = required.filter(key => !process.env[key] || process.env[key].trim() === '');
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  const dryRun = process.env.DRY_RUN === 'true';
  const maxIssues = parseInt(process.env.MAX_ISSUES_PER_CYCLE || '5', 10);
  const cycleDelayMinutes = parseInt(process.env.CYCLE_DELAY_MINUTES || '60', 10);

  return {
    sonarToken: process.env.SONAR_TOKEN,
    sonarProjectKey: process.env.SONAR_PROJECT_KEY,
    sonarOrganization: process.env.SONAR_ORGANIZATION,
    targetRepoPath: process.env.TARGET_REPO_PATH,
    targetGithubRepo: process.env.TARGET_GITHUB_REPO,
    githubToken: process.env.GITHUB_TOKEN,
    dryRun,
    maxIssues,
    cycleDelayMinutes,
    geminiApiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
  };
}
