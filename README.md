# night-shift-crew
AI agents that fix SonarQube issues overnight

## Status and honesty notes
- Built with Tirion (main builder) and Omega (workflow, checkpointing). SonarQube Cloud analyses this repo and its quality gate passes on main. Antigravity (editor) and Claude (guidance) were also used.
- Implemented: crash-safe Omega workflow, real SonarQube issue fetch, state tracking, fixer, gatekeeper and reporter modules, tests.
- NOT completed: the full 6-hour unattended run against the target (a fork of OWASP NodeGoat, Apache-2.0), because I ran out of time. No run log is claimed beyond what is in runs/ if present.
