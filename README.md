# agent-skills commands adapted for OpenCode (and Codex)

This folder records a one-time setup: the lifecycle commands from
[addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) adapted to run as OpenCode
slash commands and Codex `$` skills, plus `/go` (`$go`), a one-shot command written here that chains
the whole process.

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
   - Codex: the 3 commands that rely on personas (`ship`, `a11y`, `webperf`) run the audit inline
     using the matching skill instead.
4. **Added explicit `$ARGUMENTS` to `/build`** so `/build auto` selects autonomous mode.
5. **Built the Codex versions as skills, not slash commands.** Codex 0.177.4 no longer supports
   `~/.codex/prompts/*.md` custom-prompt slash commands (deprecated by OpenAI). Skills, invoked with
   `$name` or picked from `/skills`, are the replacement. They are marked "explicit invocation only"
   so they never trigger by accident.
6. **Left the underlying workflow skills alone.** They were already installed in `~/.agents/skills`
   (read by both OpenCode and Codex).
7. **Wrote `/go` and `$go`** — one command that runs constraints → spec → plan → one approval →
   every task → review and fix → ship gate, stopping only where it needs a human decision.
8. **Verified** (results at the end of this file).

No existing file was edited or deleted. Every path listed below is a new file, and no config file
(`opencode.json`, `config.toml`) references any of them — the commands and skills are discovered from
their folders.

---

## Where everything lives

| What | Path |
|---|---|
| This record | `README.md` |
| OpenCode commands | `~/.config/opencode/commands/` |
| OpenCode subagents | `~/.config/opencode/agents/` |
| Codex skills | `~/.codex/skills/<name>/` |
| Shared workflow skills (dependency, untouched) | `~/.agents/skills/` |
| Codex built-in skills (untouched) | `~/.codex/skills/.system/` |

---

## Files added

### OpenCode commands — `~/.config/opencode/commands/`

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

### OpenCode subagents — `~/.config/opencode/agents/`

Each is a single Markdown file whose frontmatter `name` is the agent ID used by the `subagent` tool.

| File | Agent ID | Used by |
|---|---|---|
| `code-reviewer.md` | `code-reviewer` | `/ship`, `/go` |
| `security-auditor.md` | `security-auditor` | `/ship`, `/go` |
| `test-engineer.md` | `test-engineer` | `/ship`, `/go` |
| `accessibility-auditor.md` | `accessibility-auditor` | `/a11y`, `/go` |
| `web-performance-auditor.md` | `web-performance-auditor` | `/webperf`, `/go` |

### Codex skills — `~/.codex/skills/<name>/`

Eleven folders: `spec`, `plan`, `build`, `test`, `review`, `constraints`, `code-simplify`, `a11y`,
`webperf`, `ship`, `go`. Each folder contains exactly two files:

- `SKILL.md` — frontmatter (`name`, `description` that says "Use only when the user explicitly
  invokes `$name`") plus the instructions.
- `agents/openai.yaml` — `policy.allow_implicit_invocation: false`, which is what makes them
  explicit-invocation-only.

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

Deleting files is all it takes, because only new files were added. Keep whichever you still want.

Remove all OpenCode commands (including `go.md`):

```powershell
Remove-Item "$env:USERPROFILE\.config\opencode\commands\*.md"
```

Remove all OpenCode subagents:

```powershell
Remove-Item "$env:USERPROFILE\.config\opencode\agents\*.md"
```

Remove all Codex command skills:

```powershell
Remove-Item -Recurse -Force "$env:USERPROFILE\.codex\skills\spec","$env:USERPROFILE\.codex\skills\plan","$env:USERPROFILE\.codex\skills\build","$env:USERPROFILE\.codex\skills\test","$env:USERPROFILE\.codex\skills\review","$env:USERPROFILE\.codex\skills\constraints","$env:USERPROFILE\.codex\skills\code-simplify","$env:USERPROFILE\.codex\skills\a11y","$env:USERPROFILE\.codex\skills\webperf","$env:USERPROFILE\.codex\skills\ship","$env:USERPROFILE\.codex\skills\go"
```

Delete just one, e.g.:

```powershell
Remove-Item "$env:USERPROFILE\.config\opencode\commands\go.md"
Remove-Item -Recurse -Force "$env:USERPROFILE\.codex\skills\go"
```

This folder (the README) can be deleted entirely; nothing depends on it.

The wildcard commands remove every `.md` in those two folders. If you have added commands or agents
of your own there, delete the eleven and five files named above instead of using the wildcards.

After removing OpenCode files, run `/reload` (or reopen OpenCode). After removing Codex skills, start
a new Codex session.

### What is left untouched

- `~/.agents/skills/` — the workflow skills the commands load. Leave them: other sessions use them,
  and the commands are thin wrappers around them.
- `~/.codex/skills/.system/` — Codex's built-in skills.
- `~/.config/opencode/opencode.json` and `~/.codex/config.toml` — never referenced by this setup.

If you delete the subagent files but keep the commands, `/ship`, `/a11y`, `/webperf`, and `/go` still
run, but they do the review work themselves instead of delegating. The upstream `agents/` folder has
the originals if you want them back.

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
- **Dependencies:** the commands expect the upstream skills in `~/.agents/skills/`. If you remove
  those, commands will still run but the agent will lack the workflow instructions they refer to.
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
