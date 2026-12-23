import { readSavedCheckpoint, checkpointSaver } from './workflow.mjs'; // placeholder or standalone
import { validateConfig } from './config.mjs';
import { runCycle } from './workflow.mjs';

async function main() {
  const config = validateConfig();
  console.log(`[NightShift] Starting Night Shift agent crew loop (Cycle delay: ${config.cycleDelayMinutes} minutes, Dry run: ${config.dryRun})...`);

  let isRunning = true;

  process.on('SIGINT', () => {
    console.log('\n[NightShift] Received SIGINT (Ctrl+C). Stopping cleanly...');
    isRunning = false;
    process.exit(0);
  });

  process.on('SIGTERM', () => {
    console.log('\n[NightShift] Received SIGTERM. Stopping cleanly...');
    isRunning = false;
    process.exit(0);
  });

  while (isRunning) {
    try {
      await runCycle();
    } catch (err) {
      console.error('[NightShift] Error in cycle:', err);
    }

    if (!isRunning) break;

    console.log(`[NightShift] Waiting ${config.cycleDelayMinutes} minutes until next cycle...`);
    const delayMs = config.cycleDelayMinutes * 60 * 1000;
    
    // Sleep in chunks so SIGINT is responsive
    const chunkMs = 5000;
    let elapsed = 0;
    while (isRunning && elapsed < delayMs) {
      await new Promise(resolve => setTimeout(resolve, chunkMs));
      elapsed += chunkMs;
    }
  }
}

if (process.argv[1] === import.meta.filename || process.argv[1]?.endsWith('index.mjs')) {
  main().catch(err => {
    console.error('[NightShift] Fatal error:', err);
    process.exit(1);
  });
}
