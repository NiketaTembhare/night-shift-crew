import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, agentStep, defineWorkflow, inputStep, outputStep, tool, toolStep } from '@future-agi/omega-core';

export function createSonarTools(runsDir, options = {}) {
  const logStep = (stepName, details) => {
    mkdirSync(runsDir, { recursive: true });
    const timestamp = new Date().toISOString();
    const logLine = JSON.stringify({ timestamp, step: stepName, details }) + '\n';
    writeFileSync(join(runsDir, 'execution.log'), logLine, { flag: 'a' });
  };

  const fetchSonarIssues = tool({
    name: 'fetch_sonarqube_issues',
    description: 'Read open SonarQube issues for a repository.',
    inputSchema: { repositoryKey: 'string' },
    execute: async ({ repositoryKey }) => {
      logStep('fetch_sonarqube_issues', { repositoryKey });
      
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
        type: i.type
      }));

      return { repositoryKey, issues };
    }
  });

  const analyzeSafety = tool({
    name: 'analyze_issue_safety',
    description: 'Analyze issues and pick the safe ones to automatically fix or report.',
    inputSchema: { issues: 'array' },
    execute: ({ issues }) => {
      logStep('analyze_issue_safety', { issueCount: issues.length });
      const safeIssues = issues.filter(issue => issue.severity !== 'CRITICAL' && issue.type !== 'BUG');
      const unsafeIssues = issues.filter(issue => !safeIssues.includes(issue));
      return { safeIssues, unsafeIssues };
    }
  });

  const writeReport = tool({
    name: 'write_morning_report',
    description: 'Write the morning report summarizing open issues and safe selections.',
    inputSchema: { safeIssues: 'array', unsafeIssues: 'array' },
    execute: ({ safeIssues, unsafeIssues }) => {
      logStep('write_morning_report', { safeCount: safeIssues.length, unsafeCount: unsafeIssues.length });
      const reportContent = `# Morning Report: SonarQube Analysis\n\nGenerated at: ${new Date().toISOString()}\n\n## Safe Issues Selected for Action\n${safeIssues.map(i => `- [${i.key}] ${i.message} (${i.component}:${i.line})`).join('\n')}\n\n## Unsafe / Skipped Issues\n${unsafeIssues.map(i => `- [${i.key}] ${i.message} (${i.component}:${i.line})`).join('\n')}\n`;
      mkdirSync(runsDir, { recursive: true });
      writeFileSync(join(runsDir, 'morning-report.md'), reportContent);
      return { status: 'success', reportPath: join(runsDir, 'morning-report.md') };
    }
  });

  return [fetchSonarIssues, analyzeSafety, writeReport];
}

export function createAgentTeamWorkflow() {
  return defineWorkflow({
    id: 'sonarqube-morning-report-workflow',
    name: 'SonarQube Morning Report Workflow',
    steps: [
      inputStep(),
      toolStep('fetch_issues', 'fetch_sonarqube_issues', { arguments: { repositoryKey: '{{input.repositoryKey}}' } }),
      toolStep('analyze_safety', 'analyze_issue_safety', { arguments: { issues: '{{nodes.fetch_issues.content.issues}}' } }),
      toolStep('report', 'write_morning_report', { arguments: { safeIssues: '{{nodes.analyze_safety.content.safeIssues}}', unsafeIssues: '{{nodes.analyze_safety.content.unsafeIssues}}' } }),
      outputStep('final', { inputFrom: 'nodes.report.content' })
    ]
  }).workflow;
}
