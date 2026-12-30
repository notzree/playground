# Repository Agent Guidelines

## Entire (Session & Checkpoint Tracking)

**Entire** is enabled in this repository (`.entire/settings.json`, `git-refs` checkpoint backend).

- Use `entire` as needed to inspect session history, checkpoints, trails, or prior decisions (`entire status`, `entire checkpoint`, `entire session`, `entire search`, `entire why`, `entire recap`).
- Run `entire agent-help` (or `entire agent-help <command>`) for exact, up-to-date CLI commands and flags—do not guess flags.
- Treat read-only commands (`status`, `search`, `why`, `recap`, `checkpoint list/show`, `session list`) as safe to run proactively when context helps; leave setup/account commands (`enable`, `disable`, `auth`, `configure`) to the user unless asked.

# Playground description
playground is a mobile, fasion app. we use frontier vision and image generation models to create realistic images of our users in real clothes. we help them curate their fits in weekly drops.


