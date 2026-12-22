# OpenCode `/go` runner

The runner coordinates independent acceptance and test authorship, implementation, and review. Model workers generate text in new OpenCode sessions with all tool permissions denied. Each receives one explicit file handoff in its own otherwise empty directory. The runner applies proposed files to separate snapshots through exact path ownership. Workers do not have the checkout, Git metadata, other roles' transcripts, or a shell. Checks execute separately in a local Docker container with a read-only source mount and without network or host credentials. For private checks, the runner keeps expected results on the host and compares them with the candidate's JSON output. The candidate gets one input at a time.

## Setup

Requires OpenCode V2, Node.js 22+, Git, a local Docker daemon running Linux containers, and a locally installed verification image. The image must already include the required tools and offline dependencies. Checks that need output can use `/tmp`; the checked-out files are read-only. Use a clean checkout on an existing commit. Submodules, symlinked source, unsupported paths, oversized handoffs, and projects that cannot verify under this boundary stop the run.

Install `opencode/commands/go.md` and the `opencode/go/` directory under the same OpenCode config root. On Windows the runner recognizes the native binary in the default npm install; set `GO_OPENCODE_BIN` to the native executable for other installs. On other hosts it uses `opencode` on `PATH`. The runner calls `opencode api` for normal local authentication without extracting the service credential.

By default workers use the active session's model. Set `GO_MODEL` to select a different configured fallback, or `GO_AUTHOR_MODEL`, `GO_IMPLEMENTER_MODEL`, and `GO_REVIEWER_MODEL` to tune a role. Use OpenCode's `provider/model[#variant]` syntax and the same provider across roles. Prefer a fast model with lower reasoning for routine intake, a capable model with medium reasoning for test design and implementation, and a proportionate reviewer. Increase reasoning only for a specific difficult decision. The runner records actual model selections and reported usage.

## Preparing a run

From the target repo, `node <go.mjs> where` returns the path to `draft.json`. `/go` writes an object in this shape and calls `author` to get acceptance criteria. Example for a dependency-free Node project:

```json
{
  "title": "Accept a blank greeting name",
  "summary": "This tool formats a greeting from a supplied name.",
  "usage": "Run `node src/greet.mjs` and check the project with `node --test`.",
  "release": false,
  "image": "node:24-bookworm-slim",
  "protected": [],
  "tasks": [{
    "id": "blank-name",
    "description": "A blank name should use the default greeting.",
    "product": ["src/greet.mjs"],
    "tests": ["test/greet.test.mjs"],
    "holdout": [],
    "context": ["src/greet.mjs"],
    "red": true
  }],
  "checks": [
    {"id":"greeting-test","phase":"focus","task":"blank-name","argv":["node","--test","test/greet.test.mjs"]},
    {"id":"full-suite","phase":"full","argv":["node","--test"]}
  ]
}
```

- Use exact paths. Tasks run in listed dependency order. Combine related work into one task when it needs to own the same file. Keep `context` limited to files needed to understand the change. For a non-behavioral task set `red: false` and explain with `noRedReason`; still provide an applicable focused check.
- For holdouts, name separate `.json` paths, add exactly one `holdout` check per applicable task, and describe the JSON stdin/stdout interface in `privateProtocol`. Use an existing command or trusted adapter that reads one JSON value from stdin and emits one JSON value. The author supplies test input and expected output pairs. The runner checks results outside the container and never mounts the cases. Only use holdouts this interface can exercise independently; project verification that needs a different interface stops rather than running its private suite alongside product code.
- Approval binds the contract to the base commit, provider, and image ID. List trusted check entry points, configuration and helpers in `protected`; exclude them from product and test ownership. Built-in guards also reject common protected names and direct command arguments that name product-owned files. The coordinator must identify indirect check dependencies when drafting the contract. Use the project's real gates.

The supporting commands are `where`, `author`, `status <id>`, `approve <id> <digest>`, `run <id>`, `audit <id> <result-json>`, `release <id> <verdict>`, and `publish <id>`. The OpenCode coordinator presents the contract and records the user's approval. The runner checkpoints completed slices and bounded repair counts in a local state file. Following an interruption, inspect `status` and continue the approved run. If the process died while holding the lock, confirm the runner is no longer active before removing only that run's empty `lock` directory. Leave the checkout untouched until publication.

In the draft, `audits` lists required specialist checks by ID. For each, the coordinator records a JSON object with `id`, `reviewer`, `model`, `context`, `summary`, and `verdict` (`"pass"` or `"blocked"`). The recorded decision only applies to the verified snapshot. Publish and release GO require every declared audit to pass.

Publication checks that affected files still match their starting contents and applies the verified change using Git. It leaves working-tree changes for review. The report records commands as argument arrays inside the image, the starting commit and candidate fingerprint, exit codes, role/session evidence, and review rounds. The final report body is filled in after verification. A release run additionally records the pre-launch verdict; it never deploys.

## Governance and evidence

In `draft.json`, use `risks` and `outOfScope` for short lists of material decisions, `deferred` for explicitly agreed `{item, reason, revisit}` entries, and `source` on each check to name the project rule, CI job, or plan that requires it. Deferrals are disclosed at approval; they cannot replace a required gate.

Publication writes `docs/verification/<run-id>.md` and adjacent versioned `.json`. A future engineer or agent can use the JSON to find approved criteria, check provenance, the tested snapshot and image, changed-file content fingerprints, reviewer findings, and the number and outcomes of run and repair attempts. Worker records distinguish fresh scoped handoffs from specialist context and include model/variant, instruction fingerprints, handoff size, duration, and token/cost data when OpenCode returns them. The instruction fingerprint identifies the prompt template used; it does not capture a transcript or guarantee a repeatable model answer. The evidence captures private-case counts and outcomes only. Do not put secrets, private cases, or raw logs in governance fields or audit summaries. For blocked or interrupted work, inspect the local run via `status`; a blocked run writes no success record into the checkout.

## Checks for this runner

```powershell
$env:GO_TEST_IMAGE = 'node:24-bookworm-slim'
node --test opencode/go/*.test.mjs
```

The image must be installed locally. Tests without that environment variable skip Docker-specific cases.
