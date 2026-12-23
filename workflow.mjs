import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, agentStep, defineWorkflow, inputStep, outputStep, tool, toolStep } from '@future-agi/omega-core';
import { validateConfig } from './config.mjs';
import { loadState, saveStateSafe } from './state.mjs';
import { runFixer } from './fixer.mjs';
import { handleGatekeeperAndGithub } from './gatekeeper.mjs';
import { logExecution, writeMorningReport } from './reporter.mjs';

export function createSonarTools(runsDir, options = {}) {
  const fetchSonarIssues = tool({
    name: 'fetch_sonarqube_issues',
    description: 'Read open SonarQube issues for a repository.',
    inputSchema: { repositoryKey: 'string' },
    execute: async ({ repositoryKey }) => {
      logExecution('fetch_sonarqube_issues', { repositoryKey });
      
      if (options.mockFetchIssues) {
        return options.mockFetchIssues(repositoryKey);
      }

      const token = process.env.SONAR_TOKEN;
      if (!token) {
        throw new Error('SONAR_TOKEN environment variable is missing.');
      }

      const organization = process.env.SONAR_ORGANIZATION || '';
      const projectKey = process.env.SONAR_PROJECT_KEY || repositoryKey;

      const url = new URL('https://sonarcloud.io/api/issues/search');
      url.searchParams.set('resolved', 'false');
      url.searchParams.set('projectKeys', projectKey);
      if (organization) {
        url.searchParams.set('organization', organization);
      }

      const response = await fetch(url.toString(), {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/json'
        }
      });

      if (!response.ok) {
        throw new Error(`SonarQube API error: ${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      const issues = (data.issues || []).map(i => ({
        key: i.key,
        rule: i.rule,
        severity: i.severity,
        message: i.message,
        component: i.component,
        line: i.line || 0,
        type: i.type,
        hotspot: i.isHotspot || false
      }));

      return { repositoryKey, issues };
    }
  });

  const analyzeSafety = tool({
    name: 'analyze_issue_safety',
    description: 'Analyze issues and pick small, low-risk ones (code smells / minor / major in one file, skip CRITICAL, BLOCKER, security hotspots).',
    inputSchema: { issues: 'array', maxIssues: 'number' },
    execute: ({ issues, maxIssues }) => {
      logExecution('analyze_issue_safety', { issueCount: issues.length });
      const safeIssues = [];
      const skippedIssues = [];

      for (const issue of issues) {
        if (issue.severity === 'CRITICAL' || issue.severity === 'BLOCKER' || issue.hotspot || issue.type === 'SECURITY_HOTSPOT') {
          skippedIssues.push({ ...issue, reason: `Skipped due to high severity (${issue.severity}) or security hotspot` });
          continue;
        }
        if (safeIssues.length < maxIssues) {
          safeIssues.push(issue);
        } else {
          skippedIssues.push({ ...issue, reason: 'Exceeded MAX_ISSUES_PER_CYCLE limit' });
        }
      }

      return { safeIssues, skippedIssues };
    }
  });

  return [fetchSonarIssues, analyzeSafety];
}

export function createAgentTeamWorkflow() {
  return defineWorkflow({
    id: 'sonarqube-night-shift-workflow',
    name: 'SonarQube Night Shift Workflow',
    steps: [
      inputStep(),
      toolStep('fetch_issues', 'fetch_sonarqube_issues', { arguments: { repositoryKey: '{{input.repositoryKey}}' } }),
      toolStep('analyze_safety', 'analyze_issue_safety', { arguments: { issues: '{{nodes.fetch_issues.content.issues}}', maxIssues: '{{input.maxIssues}}' } }),
      outputStep('final', { inputFrom: 'nodes.analyze_safety.content' })
    ]
  }).workflow;
}

export async function runCycle(options = {}) {
  const config = validateConfig();
  logExecution('cycle_start', { timestamp: new Date().toISOString() });

  const state = loadState();
  const runsDir = join(process.cwd(), 'runs');
  mkdirSync(runsDir, { recursive: true });

  const model = { id: 'scripted', chat: async () => ({ content: 'Analyzed.' }) };
  const tools = new ToolRegistry();
  for (const def of createSonarTools(runsDir, options)) {
    tools.register(def);
  }
  const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry().register(model) });
  
  const workflow = createAgentTeamWorkflow();
  const runner = new AgentWorkflowRunner({ runtime, agents: [] });

  console.log(`[NightShift] Running issue fetch and triage for repository ${config.sonarProjectKey}`);
  const result = await runner.run(workflow, { input: { repositoryKey: config.sonarProjectKey, maxIssues: config.maxIssues } });
  
  if (result.status !== 'succeeded') {
    throw new Error(`Workflow failed with status: ${result.status}`);
  }

  const analysisOutput = result.output;
  const safeIssues = analysisOutput.safeIssues || [];
  const skippedIssues = analysisOutput.skippedIssues || [];

  const cycleResults = [];

  // Log skipped issues
  for (const skipped of skippedIssues) {
    state.processedIssues[skipped.key] = { status: 'skipped', reason: skipped.reason, timestamp: new Date().toISOString() };
    cycleResults.push({ key: skipped.key, rule: skipped.rule, message: skipped.message, status: 'skipped', reason: skipped.reason });
  }
  saveStateSafe(state);

  // Process safe issues
  for (const issue of safeIssues) {
    if (state.processedIssues[issue.key] && state.processedIssues[issue.key].status === 'fixed') {
      console.log(`[NightShift] Issue ${issue.key} already fixed in previous state. Skipping.`);
      continue;
    }

    console.log(`[NightShift] Processing issue ${issue.key}: ${issue.message}`);
    logExecution('process_issue_start', { issueKey: issue.key });

    try {
      // 5. Fixer
      const fixerRes = runFixer({
        issue,
        targetRepoPath: config.targetRepoPath,
        dryRun: config.dryRun,
        geminiApiKey: config.geminiApiKey
      });

      if (!fixerRes.success) {
        state.processedIssues[issue.key] = { status: 'failed', error: fixerRes.reason, timestamp: new Date().toISOString() };
        saveStateSafe(state);
        cycleResults.push({ key: issue.key, rule: issue.rule, message: issue.message, status: 'failed', error: fixerRes.reason });
        logExecution('process_issue_failed', { issueKey: issue.key, error: fixerRes.reason });
        continue;
      }

      // 6. Gatekeeper
      const gateRes = await handleGatekeeperAndGithub({
        branchName: fixerRes.branchName,
        issue,
        targetRepoPath: config.targetRepoPath,
        targetGithubRepo: config.targetGithubRepo,
        githubToken: config.githubToken,
        sonarToken: config.sonarToken,
        sonarOrganization: config.sonarOrganization,
        sonarProjectKey: config.sonarProjectKey,
        dryRun: config.dryRun
      });

      state.processedIssues[issue.key] = {
        status: 'fixed',
        prNumber: gateRes.prNumber,
        qualityGateStatus: gateRes.qualityGateStatus,
        timestamp: new Date().toISOString()
      };
      saveStateSafe(state);

      cycleResults.push({
        key: issue.key,
        rule: issue.rule,
        message: issue.message,
        status: 'fixed',
        prNumber: gateRes.prNumber,
        qualityGateStatus: gateRes.qualityGateStatus
      });
      logExecution('process_issue_success', { issueKey: issue.key, prNumber: gateRes.prNumber });

    } catch (err) {
      console.error(`[NightShift] Error processing issue ${issue.key}:`, err);
      state.processedIssues[issue.key] = { status: 'failed', error: err.message, timestamp: new Date().toISOString() };
      saveStateSafe(state);
      cycleResults.push({ key: issue.key, rule: issue.rule, message: issue.message, status: 'failed', error: err.message });
      logExecution('process_issue_error', { issueKey: issue.key, error: err.message });
    }
  }

  // 7. Reporter
  writeMorningReport(cycleResults);
  logExecution('cycle_end', { timestamp: new Date().toISOString(), processedCount: cycleResults.length });

  return cycleResults;
}
