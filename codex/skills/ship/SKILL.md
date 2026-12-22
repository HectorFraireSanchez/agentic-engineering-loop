---
name: ship
description: Lifecycle command ship — run the pre-launch checklist (code quality, security, test coverage, performance, accessibility, infrastructure, docs), then synthesize a go/no-go decision with a rollback plan. Use only when the user explicitly invokes $ship.
---

Invoke the shipping-and-launch skill.

`ship` is a **fan-out orchestrator**. It runs three specialist passes in parallel against the current change, then merges their reports into a single go/no-go decision with a rollback plan. The passes operate independently — no shared state, no ordering — which is what makes parallel execution safe and useful here.

## Phase A — Parallel fan-out

If Codex multi-agent / subagents are enabled in this session, spawn three subagents concurrently in one turn, one per specialist pass, and give each only its own pass below. Otherwise run the three passes sequentially yourself in this session, keeping each pass independent (do not let one pass edit files or make decisions for another). Each pass is backed by a skill:

1. **Code review pass** — load `code-review-and-quality`. Run a five-axis review (correctness, readability, architecture, security, performance) on the staged changes or recent commits. Output the standard review template (Verdict, Critical Issues, Required Changes, Optional, Nits, What's Done Well, Verification Story).
2. **Security pass** — load `security-and-hardening`. Run a vulnerability and threat-model pass. Check OWASP Top 10 (and LLM Top 10 for AI features), secrets handling, auth/authz, input handling, dependency CVEs. Output a Security Audit Report (summary counts, findings by severity with location, impact, proof of concept, recommendation, positive observations, recommendations).
3. **Test coverage pass** — load `test-driven-development`. Analyze test coverage for the change. Identify gaps in happy path, edge cases, error paths, and concurrency scenarios. Output a Test Coverage Analysis (current coverage, recommended tests, priority).

Constraints:
- Keep the fan-out flat — one pass must not delegate to another.
- If reusing the reference personas from addyosmani/agent-skills (`code-reviewer`, `security-auditor`, `test-engineer`), you may fetch them and use their checklists and output formats.

## Phase B — Merge in main context

Once all three reports are back, synthesize them yourself (not from inside a pass):

1. **Code Quality** — Aggregate Critical/Required findings from the code review and any failing tests, lint, or build output. Resolve duplicates between reviewers.
2. **Security** — Promote any Critical/High security findings to launch blockers. Cross-reference with the code review's security axis.
3. **Performance** — Pull from the code review's performance axis; cross-check Core Web Vitals if applicable.
4. **Accessibility** — Verify keyboard nav, screen reader support, contrast (not covered by the three passes — handle directly here, or invoke the accessibility checklist).
5. **Infrastructure** — Env vars, migrations, monitoring, feature flags. Verify directly.
6. **Documentation** — README, ADRs, changelog. Verify directly.

## Phase C — Decision and rollback

Produce a single output:

```markdown
## Ship Decision: GO | NO-GO

### Blockers (must fix before ship)
- [Source pass: Critical finding + file:line]

### Recommended fixes (should fix before ship)
- [Source pass: Important finding + file:line]

### Acknowledged risks (shipping anyway)
- [Risk + mitigation]

### Rollback plan
- Trigger conditions: [what signals would prompt rollback]
- Rollback procedure: [exact steps]
- Recovery time objective: [target]

### Specialist reports (full)
- [code review report]
- [security report]
- [test coverage report]
```

## Rules

1. The three Phase A passes are independent — never let one feed into another before the merge.
2. The rollback plan is mandatory before any GO decision.
3. If any pass returns a Critical finding, the default verdict is NO-GO unless the user explicitly accepts the risk.
4. **Skip the fan-out only if all of the following are true:** the change touches 2 files or fewer, the diff is under 50 lines, and it does not touch auth, payments, data access, or config/env. Otherwise, default to fan-out. `ship` is designed for production-bound changes — when the blast radius is non-trivial, run the parallel review even if the diff looks small.
