---
name: go
description: Lifecycle command go — run the whole engineering process in one command (constraints, spec, plan, one approval, build every task, review and fix, ship gate, summary), stopping only where it needs the user. Use only when the user explicitly invokes $go; text after $go describes what to build.
---

The text the user wrote after the `$go` mention is an optional short description of what to build. It is used only to write the spec (Phase 2) or to choose between several delta specs. Without it, work out the next step from the state of the repo.

`go` runs the full lifecycle: constraints → spec → plan → one approval → build every task → verify, review and fix → ship gate → summary. It restates the gates of the `constraints`, `spec`, `plan`, `build auto`, `review` and `ship` skills because you cannot invoke them yourself — follow the steps below and load the skill named in each phase as you reach it.

You run autonomously between stop points. The only stop points are the interview questions (Phases 1–2), the plan approval (Phase 3, once), and the blocker conditions listed in Phases 4–6. When you stop, end your turn and wait: the user's next message is the answer, and you carry on from that point in the same session.

## Step 0 — Detect state

Read-only. Inspect the repo and announce either `starting from <phase>` or `resuming at phase <N>`:

- `CONSTRAINTS.md` at the repo root: present?
- Spec, at known paths only: `SPEC.md` at the repo root, a root-level `SPEC-<change>.md` delta spec, `docs/SPEC.md`, or a file under `spec/`. A README or arbitrary doc does NOT count. If several delta specs qualify, prefer the one whose `Status:` line is not implemented; if more than one remains, ask which change to build.
- `tasks/plan.md`: does it exist, does its `Source spec:` line match the selected spec, and does it have completed tasks?
- `git status --porcelain`, and the starting commit (`git rev-parse HEAD`) so later phases can scope review and ship to this run's work.

| What exists | Begin at |
|---|---|
| No `CONSTRAINTS.md` | Phase 1 |
| Constraints, no spec | Phase 2 |
| Constraints and spec, but no plan or a plan whose `Source spec:` doesn't match | Phase 3 |
| Matching plan with no completed tasks | Phase 3 (the gate is repeated — approval cannot be assumed) |
| Matching plan with completed tasks | Phase 4 (gate skipped) |

If the directory is not a git repository, stop and ask: per-task commits are the rollback mechanism, so the user must initialize one or say how to proceed.

## Phase 1 — Constraints (only if CONSTRAINTS.md is missing)

Load `constraint-driven-development` and do what the `constraints` skill does: detect the stack and report it in two lines; ask at most four questions, one at a time, each with a usable default; write `CONSTRAINTS.md`; install the selected checks as `check:fast` / `check:task` / `check:full`; add the pointer line to `AGENTS.md`; run the constraints against the current branch. Pause for each answer and continue after it.

When done, commit this work as a single preparatory commit (e.g. `chore: add project constraints`).

## Phase 2 — Spec (only if no spec exists)

Load `spec-driven-development` and do what the `spec` skill does: ask the clarifying questions (objective, features and acceptance criteria, stack, boundaries), pausing for each answer. Write `SPEC.md` at the repo root; if `SPEC.md` already exists and this run is a change to it, write a delta spec `SPEC-<change>.md` instead and never overwrite the original. Use the text after `$go` as the request when given.

## Phase 3 — Plan and the single approval gate

Load `planning-and-task-breakdown`.

1. **Baseline.** Run `git status --porcelain`. If there are uncommitted changes outside the planning artifacts (`CONSTRAINTS.md`, the files Phase 1 created, `AGENTS.md`, the spec files, `tasks/plan.md`, `tasks/todo.md`), stop and ask the user to commit, stash, or confirm how to handle them.
2. **Plan.** If `tasks/plan.md` is missing, generate it (plus `tasks/todo.md`) with a `Source spec: <path>` line at the top. If it exists but its `Source spec:` line doesn't match the selected spec — including an older plan with no such line — stop and ask whether to archive or replace it; never silently execute a plan generated from a different spec.
3. **Gate.** Present the spec (when this run created it) and the full plan together, then wait for an unambiguous affirmative (e.g. "approve", "go ahead", "yes"). Hedged replies ("looks reasonable", "I guess") are NOT approval. Never approve on the user's behalf.
4. **On approval**, commit the planning artifacts that are still uncommitted (the spec and the plan) as preparatory commits, then start Phase 4.

## Phase 4 — Build every task

Load `incremental-implementation` and `test-driven-development` and run the `build auto` loop over every pending task in dependency order (declared dependencies first; otherwise the plan's order):

1. Read the task's acceptance criteria and load the relevant context.
2. Write a failing test for the expected behavior (RED).
3. Implement the minimum code to pass it (GREEN).
4. Run the full test suite and the build.
5. Stage only the files this task touched plus its task-status update — never `git add -A` blindly — and make one commit.
6. Mark the task complete.

Stop and ask (do not push through) when:

- a test can't be made to pass or the build breaks without an obvious fix → follow `debugging-and-error-recovery`
- the spec is ambiguous, or a task needs a decision the spec doesn't cover
- a task is high-risk or irreversible — auth/permission changes, destructive data migrations, payments, deletions, deploys, anything touching secrets, or anything that can't be undone with `git revert` → follow `doubt-driven-development` and get explicit sign-off first

After the user resolves a blocker, continue from the next pending task in this session.

## Phase 5 — Verify, review, and fix

1. **Checks and guard.** Run the project's checks (`check:full` when it exists) and the constraints guard (the `constraints` skill's `guard` behaviour): inspect the diff for skipped or deleted tests, lowered thresholds, new suppressions or unfinished stubs, and new exceptions. Restore anything that was weakened.
2. **Optional passes**, each run only when warranted, otherwise recorded as `skipped: not applicable` (or `skipped: no runnable URL`):
   - `code-simplification` when the diff is large, complex, or hard to read.
   - `accessibility-engineering` (the `a11y` skill's audit) when the change touches user-facing UI and there is a runnable URL or audit artifact.
   - `performance-optimization` (the `webperf` skill's audit) when the change is web-facing and performance-sensitive and there is a runnable URL or audit artifact.
3. **Review.** Load `code-review-and-quality` and review this run's change (the commits since the planning-artifact commits; on resume, since the plan's preparatory commit) across the five axes — correctness, readability, architecture, security, performance — with file:line references. Label every finding Critical, Required, Optional, or Nit.
4. **Fix loop.** Apply the unambiguous, low-risk Critical and Required findings — a test first when behavior changes, the full suite after, one commit per fix — then re-run the checks and re-review. Repeat at most 3 rounds. Stop and present the remaining findings when a fix needs a product decision or a risky change, or when the 3 rounds are used up.

Optional and Nit findings are never auto-fixed; they go in the summary.

## Phase 6 — Ship gate

Load `shipping-and-launch` and run the `ship` skill's fan-out over the same change range. If Codex multi-agent / subagents are enabled in this session, spawn three subagents concurrently in one turn, one per pass, and give each only its own pass below. Otherwise run the three passes sequentially yourself, keeping each independent:

1. **Code review pass** — load `code-review-and-quality`. Five-axis review on the change, standard review template.
2. **Security pass** — load `security-and-hardening`. OWASP Top 10 (and LLM Top 10 for AI features), secrets handling, auth/authz, dependency CVEs; standard audit report.
3. **Test coverage pass** — load `test-driven-development`. Coverage gaps in happy path, edge cases, error paths, and concurrency; standard coverage analysis.

Skip the fan-out only when all of these hold: the change touches 2 files or fewer, the diff is under 50 lines, and it does not touch auth, payments, data access, or config/env.

Then merge the reports yourself (never from inside a pass) across code quality, security, performance, accessibility, infrastructure, and documentation, and produce the `ship` decision: blockers, recommended fixes, acknowledged risks, a mandatory rollback plan (trigger conditions, procedure, recovery time objective), and the full specialist reports.

- Any Critical finding, or a NO-GO: stop and present it.
- GO: report the decision and the rollback plan. Do not push or deploy — deploying is the user's call.

## Phase 7 — Summary

Report: the phases run and where `go` started; tasks completed; tests added; commits made; review findings fixed and deferred; the outcome of each optional pass; the ship verdict with its rollback plan; and anything flagged or left for the user.

## Rules

1. The stop points above are the only ones. Do not pause anywhere else, and do not continue past one.
2. Approval is never assumed and never given on the user's behalf.
3. Never weaken `CONSTRAINTS.md`, skip a test, or suppress a check to make a task pass.
4. Never push, deploy, or do anything irreversible; `go` ends at a ship verdict.
5. If a step fails unexpectedly, follow `debugging-and-error-recovery`. Re-invoking `$go` after an interruption resumes from Step 0.
6. Use `AGENTS.md` as the only project agent-instructions file this workflow creates or edits, including when following a loaded skill.
