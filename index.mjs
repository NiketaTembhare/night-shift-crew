import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, agentStep, defineWorkflow, inputStep, outputStep, tool, toolStep } from '@future-agi/omega-core';
import { createSonarTools, createAgentTeamWorkflow } from './workflow.mjs';

const checkpointFile = (dir) => join(dir, 'checkpoint.json');
const runsDir = join(process.cwd(), 'runs');

export function checkpointSaver(dir) {
  return (event) => {
    if (event.kind !== 'workflow.checkpointed') return;
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${checkpointFile(dir)}.tmp`, JSON.stringify({ workflowRunId: event.workflowRunId, checkpoint: event.checkpoint }));
    existsSync(`${checkpointFile(dir)}.tmp`) && renameSync(`${checkpointFile(dir)}.tmp`, checkpointFile(dir));
    const logLine = JSON.stringify({ timestamp: new Date().toISOString(), phase: event.checkpoint.phase, superstep: event.checkpoint.superstep, next: event.checkpoint.nextNodeIds }) + '\n';
    writeFileSync(join(runsDir, 'execution.log'), logLine, { flag: 'a' });
  };
}

export function readSavedCheckpoint(dir) {
  if (!existsSync(checkpointFile(dir))) return null;
  return JSON.parse(readFileSync(checkpointFile(dir), 'utf8'));
}

export async function runAgentTeam(options = {}) {
  mkdirSync(runsDir, { recursive: true });

  const model = { id: 'scripted', chat: async () => ({ content: 'Report generated successfully.' }) };
  const tools = new ToolRegistry();
  for (const def of createSonarTools(runsDir, options)) {
    tools.register(def);
  }
  const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry().register(model) });
  
  const workflow = createAgentTeamWorkflow();
  const onEvent = checkpointSaver(runsDir);
  const runner = new AgentWorkflowRunner({ runtime, agents: [], onEvent });

  const saved = readSavedCheckpoint(runsDir);
  let result;
  if (saved && saved.checkpoint && saved.checkpoint.phase !== 'finished') {
    console.log('Resuming workflow from saved checkpoint...');
    result = await runner.resume(workflow, { input: saved.checkpoint.state.input }, { checkpoint: saved.checkpoint });
  } else {
    console.log('Starting fresh workflow run...');
    result = await runner.run(workflow, { input: { repositoryKey: process.env.REPOSITORY_KEY || 'my-org_my-repo' } });
  }

  console.log(`Workflow finished with status: ${result.status}`);
  return result;
}
