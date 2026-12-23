import { execSync } from 'node:child_process';

export async function handleGatekeeperAndGithub({
  branchName,
  issue,
  targetRepoPath,
  targetGithubRepo,
  githubToken,
  sonarToken,
  sonarOrganization,
  sonarProjectKey,
  dryRun
}) {
  if (dryRun) {
    console.log(`[Gatekeeper] DRY_RUN=true: Skipping push and PR creation for branch ${branchName}`);
    return { prNumber: null, qualityGateStatus: 'DRY_RUN_SKIPPED' };
  }

  console.log(`[Gatekeeper] Pushing branch ${branchName} to origin`);
  try {
    execSync(`git push -u origin ${branchName}`, { cwd: targetRepoPath, stdio: 'pipe' });
  } catch (err) {
    throw new Error(`Failed to push branch ${branchName}: ${err.message}`);
  }

  console.log(`[Gatekeeper] Creating Pull Request on GitHub repo ${targetGithubRepo}`);
  const prTitle = `Night Shift: Fix SonarQube issue ${issue.key} (${issue.rule})`;
  const prBody = `Automated fix for SonarQube issue **${issue.key}**\n\nRule: \`${issue.rule}\`\nMessage: ${issue.message}\nFile: \`${issue.component}:${issue.line}\``;

  const prResponse = await fetch(`https://api.github.com/repos/${targetGithubRepo}/pulls`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${githubToken}`,
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Night-Shift-Agent'
    },
    body: JSON.stringify({
      title: prTitle,
      head: branchName,
      base: 'main',
      body: prBody
    })
  });

  if (!prResponse.ok) {
    const errText = await prResponse.text();
    throw new Error(`Failed to create GitHub PR: ${prResponse.status} ${errText}`);
  }

  const prData = await prResponse.json();
  const prNumber = prData.number;
  console.log(`[Gatekeeper] Created PR #${prNumber}: ${prData.html_url}`);

  // Poll SonarQube Quality Gate for up to 10 minutes
  console.log(`[Gatekeeper] Polling SonarQube quality gate for PR #${prNumber} (project: ${sonarProjectKey})`);
  const startTime = Date.now();
  const timeoutMs = 10 * 60 * 1000;
  const pollIntervalMs = 30 * 1000;

  let qualityGateStatus = 'TIMEOUT';

  while (Date.now() - startTime < timeoutMs) {
    try {
      const qgUrl = new URL('https://sonarcloud.io/api/qualitygates/project_status');
      qgUrl.searchParams.set('projectKey', sonarProjectKey);
      qgUrl.searchParams.set('pullRequest', prNumber.toString());
      if (sonarOrganization) {
        qgUrl.searchParams.set('organization', sonarOrganization);
      }

      const qgRes = await fetch(qgUrl.toString(), {
        headers: {
          'Authorization': `Bearer ${sonarToken}`,
          'Accept': 'application/json'
        }
      });

      if (qgRes.ok) {
        const qgData = await qgRes.json();
        const status = qgData.projectStatus?.status;
        console.log(`[Gatekeeper] SonarQube quality gate status: ${status}`);
        if (status === 'OK') {
          qualityGateStatus = 'OK';
          break;
        } else if (status === 'ERROR' || status === 'WARN') {
          qualityGateStatus = status;
          break;
        }
      }
    } catch (err) {
      console.warn(`[Gatekeeper] Error polling quality gate: ${err.message}`);
    }

    await new Promise(resolve => setTimeout(resolve, pollIntervalMs));
  }

  if (qualityGateStatus === 'OK') {
    console.log(`[Gatekeeper] Quality gate passed (OK). Leaving PR #${prNumber} open and labelling.`);
    // Add label 'night-shift-passed'
    await fetch(`https://api.github.com/repos/${targetGithubRepo}/issues/${prNumber}/labels`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${githubToken}`,
        'Accept': 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Night-Shift-Agent'
      },
      body: JSON.stringify({ labels: ['night-shift-passed'] })
    }).catch(() => {});
  } else {
    console.log(`[Gatekeeper] Quality gate failed or timed out (${qualityGateStatus}). Commenting and closing PR #${prNumber}.`);
    // Comment on PR
    await fetch(`https://api.github.com/repos/${targetGithubRepo}/issues/${prNumber}/comments`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${githubToken}`,
        'Accept': 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Night-Shift-Agent'
      },
      body: JSON.stringify({ body: `Night Shift automated review: Quality gate status was \`${qualityGateStatus}\`. Closing PR.` })
    }).catch(() => {});

    // Close PR
    await fetch(`https://api.github.com/repos/${targetGithubRepo}/pulls/${prNumber}`, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${githubToken}`,
        'Accept': 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Night-Shift-Agent'
      },
      body: JSON.stringify({ state: 'closed' })
    }).catch(() => {});
  }

  return { prNumber, qualityGateStatus };
}
