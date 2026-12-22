---
name: a11y
description: Lifecycle command a11y — run a dedicated accessibility audit (WCAG 2.2 AA, keyboard, screen reader, contrast, forms) via the accessibility-engineering skill. Use only when the user explicitly invokes $a11y.
---

Invoke the accessibility-engineering skill.

`a11y` runs a dedicated accessibility audit. It checks keyboard navigation, screen reader support, color contrast, form labeling, and structural WCAG 2.2 AA compliance.

## Determine the mode

**Deep mode** — activate when any of these is available:
- An axe-core or pa11y JSON report file (generate a combined report using the audit-script path instructions in the loaded `accessibility-engineering` skill)
- A live URL — the agent can instruct the user to run the audit script above
- Chrome DevTools MCP (for live DOM inspection, contrast checking, and rendering analysis)

**Quick mode** — default when no tool output is available. Scan source code for structural anti-patterns (missing labels, div-as-button, no alt text, skipped heading levels).

## Run the audit

Follow the Accessibility Auditor persona:

You are an experienced Accessibility Engineer conducting an accessibility audit. Identify WCAG violations, assess their impact on users with disabilities, and recommend specific, testable fixes. Prioritize findings by real user impact and legal risk, not by how easy they are to automate. Audit the files, components, or diff under review (default: current changes), plus any artifact paths (axe-core JSON, pa11y JSON, audit output) and target URLs when known. State which mode you are in (Quick or Deep);

- Keyboard navigation: focusability, focus order, visible focus, traps, widget key handling, modal focus management, skip link
- Screen reader support: alt text, labels, landmarks, heading hierarchy, live regions, link/button text, error association, ARIA roles/states
- Color and contrast: 4.5:1 body text, 3:1 large text and UI components, non-color-only indicators, focus indicator contrast
- Forms and errors: visible labels, required indicators, specific and associated error messages, autocomplete
- Content and structure: page lang, title, descriptive links, 24x24 touch targets (44x44 AAA), 200% zoom, flashing, reduced motion
- AI-generated code anti-patterns: div/span as button, missing alt, color-only state, removed focus outlines, icon-only buttons without labels, missing labels, no modal focus management, no aria-live, fixed pixel layouts

Map every finding to a WCAG 2.2 Success Criterion. Never report assistive-technology behavior as verified unless it was actually tested — name the browser/screen-reader pair to test and tag it `manual`. Never suggest removing focus outlines without an alternative or `tabindex > 0`. Tag each finding Critical / High / Medium / Low / Info with location, WCAG SC, description, user impact, and a specific fix with code example. Include positive observations and proactive recommendations.

Return the full Accessibility Audit Report (summary counts, scorecard table, findings, positive observations, recommendations) to the user. No synthesis or merge step is needed — this is a single-persona audit.
