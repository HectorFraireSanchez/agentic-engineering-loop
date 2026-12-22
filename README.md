# agent-skills commands adapted for OpenCode (and Codex)

This repository contains the lifecycle commands from
[addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) adapted to run as OpenCode
slash commands and Codex `$` skills, plus `/go` (`$go`), a one-shot command written here that chains
the whole process. It also contains the shared workflow skills, so you can edit and replace them
one at a time.

Installed on 2026-12-20 from the `commands/` and `agents/` folders of the upstream repo (`main`
branch). `/go` and `$go` are not upstream — they were built on top of the same skills.

---

## What was done

1. **Converted the 10 upstream lifecycle commands.** Upstream ships TOML files written for Claude
   Code / Gemini plugins. Each was converted to an OpenCode Markdown slash command: the TOML
   `description` became the frontmatter `description`, and the TOML `prompt` became the body.
2. **Installed the 5 upstream reviewer personas** (`agents/*.md`) as OpenCode subagents, because
   `/ship`, `/a11y`, and `/webperf` hand work off to them.
3. **Made wording changes only where the original assumed another tool.**
   - OpenCode: "spawn the `x` subagent" now points at OpenCode's `subagent` tool with the installed
     agent ID.
   - Codex: `a11y` and `webperf` run inline using the matching skill. `ship` and `go` use parallel
     specialist passes when subagents are available and run those passes inline otherwise.
4. **Added explicit `$ARGUMENTS` to `/build`** so `/build auto` selects autonomous mode.
5. **Built the Codex versions as skills, not slash commands.** Codex 0.177.4 no longer supports
   `~/.codex/prompts/*.md` custom-prompt slash commands (deprecated by OpenAI). Skills, invoked with
   `$name` or picked from `/skills`, are the replacement. They are marked "explicit invocation only"
   so they never trigger by accident.
6. **Copied the shared workflow skills** from `~/.agents/skills`, including their scripts and
   references. The bundled project-instructions guidance uses `AGENTS.md`. The accessibility skill
   refers to the bundled OpenCode persona by name rather than relying on the upstream directory layout.
7. **Wrote `/go` and `$go`** — one command that runs constraints → spec → plan → one approval →
   every task → review and fix → ship gate, stopping only where it needs a human decision.
8. **Verified** (results at the end of this file).

The original install added the command, subagent, and Codex skill files listed below. OpenCode and
Codex discover them from their folders without entries in `opencode.json` or `config.toml`.

---

## Repository and installation paths

| What | Editable copy in this repository | Active per-user location |
|---|---|---|
| OpenCode commands | [`opencode/commands/`](opencode/commands/) | `~/.config/opencode/commands/` |
| OpenCode subagents | [`opencode/agents/`](opencode/agents/) | `~/.config/opencode/agents/` |
| Codex command skills | [`codex/skills/`](codex/skills/) | `~/.codex/skills/` |
| Shared workflow skills | [`skills/`](skills/) | `~/.agents/skills/` |

Here `~` means your home directory (`$env:USERPROFILE` in PowerShell). The repository copies are
editing and installation sources. Editing them does not update the active versions.

---

## Files added

### OpenCode commands — `opencode/commands/`

| File | Command | Uses |
|---|---|---|
| `spec.md` | `/spec` | skill `spec-driven-development` |
| `plan.md` | `/plan` | skill `planning-and-task-breakdown` (upstream file was `planning.toml`) |
| `build.md` | `/build`, `/build auto` | skills `incremental-implementation`, `test-driven-development` |
| `test.md` | `/test` | skill `test-driven-development` (+ `browser-testing-with-devtools` for browser issues) |
| `review.md` | `/review` | skill `code-review-and-quality` (replaces OpenCode's built-in `/review`) |
| `constraints.md` | `/constraints [check\|guard\|ratchet]` | skill `constraint-driven-development` |
| `code-simplify.md` | `/code-simplify` | skill `code-simplification` |
| `a11y.md` | `/a11y` | skill `accessibility-engineering` + subagent `accessibility-auditor` |
| `webperf.md` | `/webperf` | subagent `web-performance-auditor` |
| `ship.md` | `/ship` | skill `shipping-and-launch` + subagents `code-reviewer`, `security-auditor`, `test-engineer` in parallel |
| `go.md` | `/go`, `/go <what to build>` | all of the above, restated in one command |

### OpenCode subagents — `opencode/agents/`

Each is a single Markdown file whose frontmatter `name` is the agent ID used by the `subagent` tool.

| File | Agent ID | Used by |
|---|---|---|
| `code-reviewer.md` | `code-reviewer` | `/ship`, `/go` |
| `security-auditor.md` | `security-auditor` | `/ship`, `/go` |
| `test-engineer.md` | `test-engineer` | `/ship`, `/go` |
| `accessibility-auditor.md` | `accessibility-auditor` | `/a11y`, `/go` |
| `web-performance-auditor.md` | `web-performance-auditor` | `/webperf`, `/go` |

### Codex command skills — `codex/skills/<name>/`

Eleven folders: `spec`, `plan`, `build`, `test`, `review`, `constraints`, `code-simplify`, `a11y`,
`webperf`, `ship`, `go`. Each folder contains exactly two files:

- `SKILL.md` — frontmatter (`name`, `description` that says "Use only when the user explicitly
  invokes `$name`") plus the instructions.
- `agents/openai.yaml` — `policy.allow_implicit_invocation: false`, which is what makes them
  explicit-invocation-only.

### Shared workflow skills — `skills/<name>/`

The 26 skill folders cover the commands' direct and indirect workflow dependencies, plus
`using-agent-skills` for workflow discovery. Each folder has a `SKILL.md` and includes any installed
supporting files such as `references/`, `scripts/`, or examples.

| Area | Skill folders |
|---|---|
| Discovery and design | `using-agent-skills`, `interview-me`, `idea-refine`, `spec-driven-development`, `planning-and-task-breakdown`, `context-engineering`, `api-and-interface-design`, `documentation-and-adrs`, `source-driven-development` |
| Building and testing | `constraint-driven-development`, `incremental-implementation`, `test-driven-development`, `browser-testing-with-devtools`, `debugging-and-error-recovery`, `doubt-driven-development`, `git-workflow-and-versioning`, `deprecation-and-migration` |
| Review and release | `code-review-and-quality`, `code-simplification`, `security-and-hardening`, `performance-optimization`, `accessibility-engineering`, `frontend-ui-engineering`, `observability-and-instrumentation`, `ci-cd-and-automation`, `shipping-and-launch` |

The snapshots do not bundle the OpenCode or Codex runtimes or external tools used by some skills,
such as Chrome DevTools MCP for browser tests or a project's test runner.

## Install or replace individual items

Copy the file or folder you want from the repository to its corresponding location in the table
above. For a skill, copy the **whole named folder** so its local references, scripts, and metadata
stay together. To install both platforms from scratch, copy the contents of all four source
directories into their matching destinations.

For an existing skill, move its installed folder to a backup location outside the skill discovery
directories before copying the replacement. This avoids keeping stale files from the old skill or
loading two versions. For example, after backing up the installed `test-driven-development` folder,
run this from the repository root:

```powershell
Copy-Item -LiteralPath '.\skills\test-driven-development' -Destination "$env:USERPROFILE\.agents\skills\test-driven-development" -Recurse
```

Keep the skill directory and the `name` in `SKILL.md` the same unless you also update every command
or skill that refers to it. To roll back, move the replacement out and restore the backup to its
original path. Use `/reload` in OpenCode if an edit is not picked up, and start a new Codex session
after replacing its skills.

---

## How the commands fit together

```
/constraints   quality bar: CONSTRAINTS.md + check:fast / check:task / check:full
    ↓
/spec          SPEC.md (or a SPEC-<change>.md delta spec)
    ↓
/plan          tasks/plan.md + tasks/todo.md, each task with acceptance criteria
    ↓
/build         one task per run
/build auto    every task after one approval (RED → GREEN → suite → build → commit, per task)
    ↓
/test          TDD on demand, Prove-It pattern for bugs
    ↓
/review        five-axis review: correctness, readability, architecture, security, performance
/code-simplify /a11y /webperf   optional targeted passes
    ↓
/ship          code-reviewer + security-auditor + test-engineer in parallel → GO / NO-GO + rollback plan
```

`/go` collapses this whole chain into one command with a single approval gate.

---

## `/go` and `$go` — the one-shot command

`/go` (OpenCode) and `$go` (Codex) run the whole lifecycle in one command and stop only where they
need you. Text after the command is an optional description of what to build; with none, the state of
the repo decides the next phase.

- **How it decides where to start.** It inspects the repo for `CONSTRAINTS.md`, a spec (`SPEC.md`, a
  root `SPEC-<change>.md`, `docs/SPEC.md`, or `spec/`), and `tasks/plan.md` with its `Source spec:`
  line and completed tasks, then begins at the first phase that still has work: constraints, spec,
  plan + approval, or build. Re-running it after an interruption resumes from there.
- **One approval gate.** Interview questions for constraints and spec still pause for answers. After
  that, the spec (when new) and the full plan are presented once; nothing is built until you approve
  them clearly. Hedged replies are not approval. The gate is skipped on resume only when the approved
  plan already has completed tasks.
- **After the build loop.** It runs the project checks and the constraints guard, the optional passes
  when they apply (code-simplify for a large or complex diff, a11y for UI changes, webperf for
  performance-sensitive web changes; each is reported as skipped otherwise), a five-axis review, and
  auto-fixes unambiguous low-risk Critical/Required findings for up to 3 rounds. Findings that need a
  product decision stop for you.
- **It ends at a ship verdict.** The `/ship` review runs and the result is a GO or NO-GO with a
  rollback plan. It never pushes or deploys.
- **Extra safeguard not in the original design:** if the directory is not a git repository, it stops
  and asks, because per-task commits are its rollback mechanism.

**How it composes the other commands.** `/go` and `$go` restate the gates of the commands above rather
than calling them, because the agent cannot invoke a command from inside another one. If you change
one of the individual commands, make the matching change in `go.md` and `go/SKILL.md`.

---

## How to use

- **OpenCode:** type `/spec`, `/plan`, `/build`, `/build auto`, `/test`, `/review`, `/constraints`,
  `/code-simplify`, `/a11y`, `/webperf`, `/ship`, `/go` in the TUI. No restart needed; OpenCode
  reloads these automatically. `/ship` launches three subagents at once; `/a11y` and `/webperf` each
  launch one.
- **Codex:** start a new session, then type `$spec`, `$plan`, `$build`, `$build auto`, `$test`,
  `$review`, `$constraints [check|guard|ratchet]`, `$code-simplify`, `$a11y`, `$webperf`, `$ship`,
  `$go` (or pick them from `/skills`). In Codex, the text after the `$name` is simply part of your
  message; the skill instructions read it.

---

## How to uninstall

To uninstall only `/go` and `$go`:

```powershell
Remove-Item -LiteralPath "$env:USERPROFILE\.config\opencode\commands\go.md"
Remove-Item -LiteralPath "$env:USERPROFILE\.codex\skills\go" -Recurse
```

To uninstall the full adaptation, run the following from the repository root. It targets only the
installed names listed in this repository and previews the removals with `-WhatIf`. Back up any
local edits you want to keep, then rerun without `-WhatIf` when the preview is correct.

```powershell
$commandNames = 'spec','plan','build','test','review','constraints','code-simplify','a11y','webperf','ship','go'
$agentNames = 'code-reviewer','security-auditor','test-engineer','accessibility-auditor','web-performance-auditor'
foreach ($name in $commandNames) {
    $command = "$env:USERPROFILE\.config\opencode\commands\$name.md"
    $skill = "$env:USERPROFILE\.codex\skills\$name"
    if (Test-Path -LiteralPath $command) { Remove-Item -LiteralPath $command -WhatIf }
    if (Test-Path -LiteralPath $skill) { Remove-Item -LiteralPath $skill -Recurse -WhatIf }
}
foreach ($name in $agentNames) {
    $agent = "$env:USERPROFILE\.config\opencode\agents\$name.md"
    if (Test-Path -LiteralPath $agent) { Remove-Item -LiteralPath $agent -WhatIf }
}
```

The original adaptation reused `~/.agents/skills/`, so the uninstall above leaves shared skills
available to other workflows. If you installed a shared skill only for this adaptation, you can
remove that named folder from `~/.agents/skills/` too. If you replaced a pre-existing shared skill,
restore your backup instead. Codex's `.system` skills, both platforms' config files, and project
artifacts generated by the commands are separate from this installation. After uninstalling, use
`/reload` in OpenCode and start a new Codex session.

---

## Notes worth remembering

- **Codex cannot have true `/slash` commands in this version.** Custom prompts were removed in
  0.177.4; skills invoked with `$name` are the closest working equivalent. Do not bother adding
  `~/.codex/prompts/*.md` — that mechanism is dead.
- **`/review` overrides OpenCode's built-in `review` command.** Deleting `review.md` brings the
  built-in back.
- **Arguments:** `/build auto` (or `all`) runs the full plan after one approval; plain `/build` does
  the next single task. `/constraints check|guard|ratchet` work the same way. `/go` takes an optional
  description of what to build. Other commands accept text and pass it to the agent.
- **Upstream updates are not automatic.** These are snapshots of `main` as of 2026-12-20. If the
  upstream repo changes a command, edit the matching file by hand. TOML→Markdown conversion is
  trivial: frontmatter `description` + body = the TOML `prompt` text. `/go` has no upstream, so it
  only needs editing if you change one of the commands it restates.
- **Upstream license:** see [`LICENSE`](LICENSE) for the MIT notice from `addyosmani/agent-skills`.
- **Tested:** in OpenCode, all 11 commands and 5 subagents are listed; `/build auto` and plain
  `/build` were run in an empty throwaway project and behaved as designed (loaded the right skills,
  stopped because no spec existed). In Codex, all 11 skills were listed via its skills API with zero
  errors, and `codex exec '$build auto'` picked up the `build` skill plus the two skills it
  references. `/go` was dry-run in a throwaway git repo with a `CONSTRAINTS.md` and `SPEC.md`: it
  detected "starting from phase 3", wrote `tasks/plan.md` and `tasks/todo.md`, and stopped at the
  approval gate without writing code or committing. Test sessions and temp folders were removed
  afterwards.
- **Not yet exercised:** a full `/go` run past the approval gate (build, review/fix loop, ship gate),
  and `$go` in Codex beyond the skill being listed and read.
