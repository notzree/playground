# pstack on Antigravity (Harness Adapter)

Only apply this mapping when running a `pstack` skill (e.g., `poteto-mode`, `architect`, `interrogate`, `unslop`, `no-comments`, `sharpen`, `blast-radius`, `figure-it-out`, `reframe`, `tdd`, `why`).

- **Plugin root (`<pstack>`):** `.agents/plugins/pstack`
- **Leaf principles (zero-bloat storage):** Read `principle-<name>` from `<pstack>/references/principles/principle-<name>/SKILL.md` instead of `../principle-<name>/SKILL.md`.
- **Tool mapping (Cursor → Antigravity):**
  - `Task` → `invoke_subagent` (`TypeName: "research"` when `readonly: true`; `TypeName: "self"` or a `define_subagent` from `<pstack>/agents/poteto-agent.md` / `comment-sicko.md` with `EnableWriteTools: true` when writing).
  - `AskQuestion` → `ask_question`.
  - Todolist → `update_steps`.
  - `environment: "cloud"` → `Workspace: "branch"` or `"share"`; `environment: "local"` → `Workspace: "inherit"`.
  - `Grep` / `Glob` → `run_command` with `rg` / `find`.
  - `run_in_background: true` → default on `invoke_subagent`; omit.
  - `model:` Cursor slugs (e.g. `claude-opus-*`, `auto`, `inherit-parent`) → `Model: "inherit"` (or `"pro"` / `"flash"` when explicitly needed); never pass Cursor model slugs.
  - Fan-out (`swarm` skill) → parallel `invoke_subagent` calls or `run_workflow` (do not invoke the `swarm` tool unless `/swarm` is active).
  - Transcripts → `<appDataDir>/brain/<conversation-id>/.system_generated/logs/transcript.jsonl`.
  - Missing Cursor-only plugins (`cursor-team-kit` `/deslop`, `control-ui`, `control-cli`) → substitute `unslop` + `no-comments` + local test/smoke verification.
