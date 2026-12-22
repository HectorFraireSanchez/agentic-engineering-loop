# Agentic Engineering Loop

**Ask OpenCode for a bug fix or feature. Get back a tested code change and a report that shows how it was checked.**

Agentic Engineering Loop is a `/go` command for OpenCode. You describe what should change and approve what the result must do. One AI session writes the tests, another writes the code, and a fresh session reviews both. A local Node.js runner enforces who may change which files, runs the checks in Docker, and puts the verified changes and reports in your Git working tree for inspection. `/go` does not push or deploy.

The separation matters because the same session can misunderstand a requirement and write tests that confirm its own mistake. With `/go`, the implementer can read the tests but cannot edit them to make a failing check pass.

[Follow the loop](#the-loop-from-request-to-verified-change) · [Reproduce the checks](#reproduce-the-checks) · [Engineering case study](docs/case-study.md) · [Install and configure](docs/installation.md)

## The loop from request to verified change

```mermaid
flowchart TD
    Request["You describe a change with /go"] --> Plan["Coordinator drafts scope; independent author proposes acceptance criteria"]
    Plan --> Approve["You approve the scope, criteria, and checks"]
    Approve --> Tests["Test author writes tests for the next task"]
    Tests --> Baseline["Runner checks the tests against existing code in Docker"]
    Baseline -->|Baseline matches expectations| Code["Implementer changes assigned product files"]
    Baseline -->|Unexpected result| Stop["Stop and report the blocker"]
    Code --> Focus["Runner runs focused and applicable private checks"]
    Focus -->|Failed checks| Code
    Focus -->|Pass; more tasks| Tests
    Focus -->|Pass; all tasks done| Suite["Runner checks the combined change: focused checks, full suite, and applicable private checks"]
    Suite --> Review["Fresh reviewer examines the code, tests, and results"]
    Review -->|Repairable blocker| Repair["Owning role repairs code or tests"]
    Repair -->|Focused checks pass| Suite
    Repair -->|Focused checks fail| Stop
    Review -->|Unresolved blocker| Stop
    Review -->|Checks pass; no blocking findings| Gates["Pass any required audits or release gate"]
    Gates -->|All requirements met| Done["Copy verified files and Markdown and JSON reports to the local checkout"]
    Gates -->|Blocked| Stop
```

Both repair loops have limits. If a required check or review finding remains unresolved, `/go` stops instead of copying the candidate into your checkout.

## Who can change what

| Role | Responsibility and boundary |
|---|---|
| **You and the OpenCode coordinator** | Agree on what success looks like before implementation. Approval binds the scope, file ownership, and checks to a specific Git commit, model provider, and container image. An interrupted run can resume under that same approval. |
| **Test author** | Proposes changes to assigned test files and supplies private cases when configured. A review finding about a test goes back to the test author. |
| **Implementer** | Reads the relevant code and visible tests, then proposes changes only to assigned product files. The runner rejects edits to tests, protected files, or the approval contract. |
| **Reviewer** | Starts in a fresh session, inspects the integrated changes and check results, and reports findings without editing files. |
| **Node.js runner** | Gives workers scoped context and no tool access. It validates proposed edits against exact file paths, runs the approved checks, and decides whether the result can be copied into your checkout. |

## What the tests prove

Take a bug where an empty name should produce `Hello, stranger!`. The test author writes an assertion for that output before the implementer writes the fix.

1. **Show the bug first.** For tasks that require an expected failure, the runner checks that the new assertion fails on the existing code for the expected reason. A broken test runner or a test that already passes does not count.
2. **Show the fix works without breaking other behavior.** Focused checks give fast feedback on the current task. After all tasks pass, the runner reruns the focused checks and the full suite on the combined change to catch regressions and interactions between tasks.
3. **Check extra cases without sharing the answers.** When private checks are configured, the candidate receives one JSON input at a time. Expected answers stay outside the container, where the runner compares them with the output. Private checks run for the task and again on the combined change.

Docker gives generated code and tests a separate execution environment: Linux containers run offline with a read-only source mount, and the run records the image used. That makes the checks easier to reproduce and keeps the test process from rewriting what it is meant to verify. The tradeoff is that tools and dependencies must already be in the image, and checks must work offline.

Tests show whether the agreed behavior holds; fresh review can catch problems the assertions missed. The Markdown and JSON reports tie check results, review findings, and repair attempts to the exact candidate that was checked. That gives a human enough context to review the change and understand why it passed.

## Reproduce the checks

From the repository root, use **Node.js 22+**, **Git**, and a local Docker daemon running Linux containers:

```bash
docker pull node:24-bookworm-slim
GO_TEST_IMAGE=node:24-bookworm-slim node --test 'opencode/go/*.test.mjs'
```

PowerShell:

```powershell
docker pull node:24-bookworm-slim
$env:GO_TEST_IMAGE = 'node:24-bookworm-slim'
node --test 'opencode/go/*.test.mjs'
```

**22 tests passed with Docker enabled.** The suite uses deterministic worker responses where needed, so it does not require an account or model calls. It covers unauthorized edits, expected baseline failures, a reviewer-requested repair, a private-check failure and retry, resumed work, and guarded publication.

The separate [live demo](docs/verification/opencode-go.md#reproduce) uses an OpenCode V2 session and a configured model. A bug-fix pilot and a three-task feature pilot ran through the OpenCode service. The latest bug pilot passed **8 visible tests and 11 private cases** and published both evidence formats. The report distinguishes those live results from the deterministic tests and lists what was not exercised.

## Run it on a project

[Install the command, runner, and companion skills](docs/installation.md), then open OpenCode in a clean Git checkout and enter, for example:

```text
/go Make empty greeting names use a default without changing other greetings
```

Review the proposed criteria and checks before approving. `/go` is designed for projects whose required checks can run offline in a read-only Linux container. Private checks currently support a JSON stdin/stdout interface. The [runner guide](opencode/go/README.md) covers contract fields, model selection, audit requirements, and blocked runs.

## Explore the repository

| Path | What to look at |
|---|---|
| [`opencode/commands/go.md`](opencode/commands/go.md) | Approving and coordinating a change from OpenCode |
| [`opencode/go/`](opencode/go/) | Node.js runner: contract validation, worker sessions, Docker isolation, and Git publication |
| [`opencode/go/loop.test.mjs`](opencode/go/loop.test.mjs) | Expected failure, review-driven repair, checkpoint resumption, and evidence tests |
| [`docs/case-study.md`](docs/case-study.md) | Design tradeoffs and a walkthrough of what failed during development |
| [`codex/skills/`](codex/skills/) · [`skills/`](skills/) | Codex command wrappers and shared lifecycle skills; Codex `$go` is prompt-driven and does not use the isolated runner |

## Attribution and license

The lifecycle skills, reviewer personas, and command patterns are adapted from Addy Osmani’s [agent-skills](https://github.com/addyosmani/agent-skills). The OpenCode `/go` coordinator, runner, role isolation, verification evidence, tests, and pilots are additions in this repository. See the [MIT license and upstream notice](LICENSE).
