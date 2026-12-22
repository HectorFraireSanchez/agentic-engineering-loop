# Case study: making AI-written changes verifiable

## Problem and scope

The goal was to let AI do most of the coding and testing while keeping a human accountable for scope and a runner accountable for the gates. A single agent can accidentally encode its own interpretation in both implementation and tests. A checklist in a prompt cannot reliably prevent that agent from changing a test it just failed.

This project started from Addy Osmani’s lifecycle skills and added a local OpenCode runner around them. The key engineering work was deciding which outcomes required human judgment, where fresh model context mattered, and what could be enforced by ordinary code.

## The decisions

| Decision | Alternative and tradeoff |
|---|---|
| **Fresh, tool-denied sessions return file proposals.** The runner only accepts changes to the owning role's paths. | Separate Git worktrees prevent accidental overlap, but alone they do not restrict a model's shell. A proposal interface makes the allowed changes enforceable, at the cost of narrower handoffs and bounded file sizes. |
| **Approve criteria and verification before allowing implementation.** Bind approval to the contract, starting commit, provider, and verification image. | Reconfirming every step adds friction. Continuing on a changed contract makes the original approval meaningless. The runner can resume matching work and rejects mismatched approval. |
| **Keep expected private results outside the candidate container.** Run each JSON input separately and compare on the host. | Mounting a private suite is more flexible but lets candidate code see the suite. The selected interface only fits behavior that can be checked through JSON stdin/stdout. |
| **Use deterministic checks and independent review.** A reviewer can send a required finding back to the role that owns the affected file, with at most two automatic repair attempts per task. | Tests alone can miss design issues; a model-only review is not a test result. Running sequentially and limiting repair rounds trades speed on larger changes for predictable state and bounded rework. |

## What failed during development

- **The first boundary tests exposed a Windows path issue.** A separately authored test required rejecting a differently cased path. The implementation was changed to check actual directory-entry spelling.
- **Review exposed gaps in verification coverage.** Early code could omit final focused checks and accepted a retained stdout tail as if it were complete. The final loop reruns focused checks on the integrated snapshot and rejects truncated private output.
- **A live feature run exposed a false baseline block.** The model-authored assertion message was outside the short diagnostic shown to workers. The runner now matches the expected failure against the full bounded output before shortening feedback. The same approved run resumed and passed.
- **An interrupted private check could be missing from the report.** The runner now records a sanitized attempt before stopping, so a future engineer can distinguish a successful retry from a first-pass result.

## Evidence and limits

The [verification report](verification/opencode-go.md) includes commands, the tested environment, live pilot results, and who checked what. The final deterministic suite passed 22 tests. The bug and multi-task live pilots confirmed the OpenCode service integration on synthetic projects. No production rollout, broad cross-project benchmark, or live terminal approval conversation was measured. Model quality still affects proposals; the runner controls what can be accepted and published.

## Resume wording

Use the wording that matches the parts you can explain in detail:

- Designed and built an OpenCode workflow for AI-assisted software delivery, separating test authorship, code generation, and review through scoped model sessions, explicit file ownership, and isolated Docker verification.
- Implemented resumable approval gates and auditable Markdown/JSON reports that tie acceptance criteria, check results, and repair history to a verified Git snapshot; validated the workflow with 22 automated tests and two live pilot scenarios.

## Interview walkthrough

1. **Start with the failure mode:** “The agent that writes a change shouldn't be able to change the tests that judge it.”
2. **Show the boundary:** Open [`contract.mjs`](../opencode/go/contract.mjs) for role ownership, [`worker.mjs`](../opencode/go/worker.mjs) for the text-only handoff, and [`boundary.mjs`](../opencode/go/boundary.mjs) for the isolated verification command.
3. **Show the feedback loop:** Walk through the [test](../opencode/go/loop.test.mjs) that demonstrates the expected failure, a private-check interruption and retry, a reviewer finding, and proof that the final result was saved.
4. **Close with a tradeoff:** Explain why JSON holdouts are deliberately narrow and what additional evidence you would want before adapting the workflow to larger, dependency-heavy projects.
