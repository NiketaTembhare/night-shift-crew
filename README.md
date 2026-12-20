# Tech Debt Night Crew

Automated overnight tech debt and SonarQube issue resolution agent crew built with `@future-agi/omega-core`.

## Overview

The Tech Debt Night Crew orchestrates five specialized agent roles in a crash-safe Omega workflow:
1. **Scanner**: Fetches open issues from the SonarQube Cloud API using `SONAR_TOKEN` and `SONAR_PROJECT_KEY`.
2. **Triage**: Evaluates issues via model evaluation (`ProviderRegistry`), picking small low-risk items and recording explicit skip reasons.
3. **Fixer**: Creates isolated git branches and invokes the Tirion CLI headlessly (`tirion --prompt "..." --headless`) in `TARGET_REPO_PATH`.
4. **Gatekeeper**: Pushes branches (never to `main`), verifies quality gates, and opens pull requests with automatic retry on failure.
5. **Reporter**: Generates a comprehensive morning report at `runs/morning-report.md`.

## Environment Variables (`.env`)

Copy `.env.example` to `.env` and configure:
- `SONAR_HOST_URL`: SonarQube instance URL (default: `https://sonarcloud.io`)
- `SONAR_TOKEN`: SonarQube Cloud API token (never commit `.env`)
- `SONAR_PROJECT_KEY`: SonarQube project key
- `AGENT_MODEL`: Model ID (e.g. `gemini-2.5-flash`)
- `PROVIDER_API_KEY`: API key for model provider
- `TARGET_REPO_PATH`: Path to target repository (default: `.`)
- `MAX_ISSUES_PER_RUN`: Maximum issues processed per cycle (default: `5`)
- `DRY_RUN`: Set to `true` to run safely without modifying branches or running real push/PR commands during testing (default: `true`)
- `CYCLE_DELAY_MS`: Delay between cycles in milliseconds (default: `3600000` for 1 hour)

## How to Run

Start the continuous night crew loop:
```sh
npm start
```

## How to Test

Run the test suite:
```sh
npm test
```

## How to Test Crash Recovery

The workflow persists checkpoints in `checkpoint.json` and records execution events in `runs/execution.log`. To test crash recovery:
1. Interrupted runs automatically save their state to `checkpoint.json`.
2. Restarting `npm start` detects existing checkpoints and resumes seamlessly using `runner.resume(...)`.
