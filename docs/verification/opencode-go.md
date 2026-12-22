# OpenCode `/go` verification

Verified on Windows with OpenCode 2.6.6, Node.js 24.19.0, Git, and Docker Desktop running Linux containers. The local verification image was `node:24-bookworm-slim`, ID `sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202`.

## Reproduce

From this repository in PowerShell, with the image available locally:

```powershell
$env:GO_TEST_IMAGE = 'node:24-bookworm-slim'
node --test 'opencode/go/*.test.mjs'
git diff --check
```

All 22 tests passed with Docker enabled. The suite covers rejected path aliases and unauthorized edits, preserved ignored files, bounded output capture, test-first checks, a reviewer-requested repair, private inputs and host-side comparison, a blocked baseline run, reopening an approved run, and guarded publication with a required specialist result. It also checks that the published JSON omits private paths and unrecognized audit fields, retains repair history, and binds the audit to the tested snapshot. The review-fix test uses deterministic worker responses and real Docker checks.

To exercise the live OpenCode provider, run the two synthetic pilots from an OpenCode shell or configure `GO_MODEL` as described in the [runner README](../../opencode/go/README.md). They create separate temporary Git repositories. The following switch approves only these fixed demo contracts and does not alter the real approval flow.

```powershell
$env:GO_PILOT_APPROVED = 'yes'
node opencode/go/pilot.mjs bug
node opencode/go/pilot.mjs feature
```

The pilot prints the temporary checkout and verification file. Generated tests and model usage can vary between runs.

## Live results

| Pilot | Starting commit / tested snapshot | Results |
|---|---|---|
| Blank greeting bug | `f4a063d20730e0a374cd028fa478f63e325169c2` / `5c0803a2f581b2a8419390562c34f6f2a7f414b61a317db2a802212ba83fd501` | Expected assertion failure before implementation; 4 visible tests and 8 private cases passed, including final rechecks. Fresh review passed; Git applied the verified change and wrote README/evidence. |
| Greeting, word count, and clamping | `bacc1f8eb676817890550445f2deea09e2608efa` / `c0f34dc401330c4d6cd46bf83bae05982332de266fb11e6e2e020be7f2d36831` | Each task showed its expected baseline assertion failure. Final focused checks, the combined suite (11 tests), and 7 private cases passed. Resumed the saved approval after a false block caused by diagnostic truncation. Fresh review noted an optional question about reversed clamp bounds; the approved task only covered ordered bounds. |

The bug suite ran `node --test test/greet.test.mjs`. The feature ran each file independently using `node --test`, then `node --test test/greet.test.mjs test/count.test.mjs test/limit.test.mjs` on the integrated snapshot. Private values are omitted.

After adding the governance records, the live bug pilot (`20261222052848037-67cd623ffca2`) published both formats from base `1fbabb592956a080be30ad750671173a1eb1f3de`, tested snapshot `acd3dc21daab919658abdd6d747262883621bfe79a6843d6f5f2210c80b0389b`. It showed the expected baseline failure and then passed eight visible tests, eleven private cases, and fresh review. The published JSON was parsed and checked for four worker records with instruction fingerprints and handoff sizes, three changed-file records, and no private case path. The four live workers reported 10,410 input tokens, 871 output tokens, and 116 reasoning tokens in total (provider counters as returned).

## Who checked what

- **Boundary test author:** Test Engineer subagent, separate detached Git worktree and fresh scoped task. Wrote only `boundary.test.mjs` (`558d544`); the first integrated run caught a Windows case mismatch, which was fixed in the implementation.
- **Runner implementation and verification:** Parent OpenCode build agent, with full project context; implemented the runner and ran deterministic and synthetic OpenCode pilots.
- **Independent reviewer:** Code Reviewer subagent, read-only with an explicit scope and fresh initial context. Found gaps in private-case isolation, checker-file protection, publication preimages, final focused checks, and provider binding. Follow-up checked these fixes and caught stdout truncation and a host-side pilot rerun. The final harness rejects truncated private output and no longer runs model-authored artifacts on the host. Earlier synthetic pilot reruns on the host are excluded from the verification claims.
- **Governance follow-up:** The same read-only reviewer checked the new evidence path and flagged three issues: legacy extra fields, an interruption between terminal status and attempt history writes, and missing records for private checker failures. The final deterministic run covered field projection, the atomic terminal checkpoint, and failed private verification followed by a successful retry.
- **Live pilot workers:** The active provider/model was `openai/gpt-6.2-sol#medium` in both pilots. Each invocation was a fresh text-only OpenCode session with a scoped handoff. The bug used four calls: criteria author, test author, product implementer, and integrated reviewer. The resumed feature used nine calls: one criteria author, four test-author calls including the diagnostic retry, three product workers, and one integrated reviewer. The generated reports record actual session IDs, timings, and token usage.

The pilots covered the single approval at the runner API boundary and used the local OpenCode service for generation. They did not drive a full interactive approval conversation in the TUI, and did not exercise production release checks or a browser deployment.
