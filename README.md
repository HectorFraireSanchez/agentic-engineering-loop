# Agentic Engineering Loop

**A local OpenCode workflow that turns one approved change into independently tested, reviewed, and documented code.**

AI can write an implementation and still miss the requirement, especially if the same session writes the tests and judges its own work. This project separates those roles and puts the acceptance criteria, permitted edits, and verification gates under a deterministic runner. The result is a local Git change a human can inspect, with evidence of how it was checked.

[Reproduce the checks](#reproduce-the-checks) · [Engineering case study](docs/case-study.md) · [Verification report](docs/verification/opencode-go.md) · [Install and configure](docs/installation.md)

## How `/go` works

```text
Request → Independent acceptance criteria → Human approval
        → Write tests → Observe expected failure → Implement
        → Focused checks + full suite + applicable private checks
        → Fresh review → Bounded repairs if needed
        → Publish verified files + evidence into the local checkout
```

| Design choice | What the runner enforces |
|---|---|
| **One approval tied to a specific change** | The approved contract binds the criteria, ordered tasks, file ownership, checks, base commit, provider, and container image. An interrupted run can resume the same contract. |
| **Separate model sessions and permissions** | Test author, implementer, and reviewer get fresh sessions with role-specific handoffs and no tool access. The runner validates proposed edits against exact file allowlists. The implementer cannot edit tests or the approval contract. |
| **Verification outside the model** | Approved commands run in offline Linux containers with read-only source. For optional private checks, each candidate process receives one JSON input; comparison to the expected result happens outside the container. |
| **Evidence tied to the result** | The runner saves Markdown and JSON with check commands and outcomes, snapshot identifiers, review findings, repair history, and available model usage. A failed required gate blocks publication. |

Publication leaves changes in the local working tree for inspection. The workflow does not push or deploy.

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
