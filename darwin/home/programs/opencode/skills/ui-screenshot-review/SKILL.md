---
name: ui-screenshot-review
description: Lightweight screenshot and interaction review for UI changes when the work preset or user selects this workflow.
---

# Work UI review

The coordinator gathers the evidence; `ui-reviewer` gives an independent
read-only assessment. Use this workflow on its own.
Check the effective available-agent set before dispatch. If `ui-reviewer` is
unavailable, continue evidence gathering and report independent review as
**NOT VERIFIED**. Do not substitute another role or override the selection.

1. List the affected pages and states, the expected visible change on each,
   and the interactions needed to reach them. Start with one viewport; add a
   second size if the task affects responsive layout.
2. Capture a baseline before the first edit when possible. After the change,
   repeat each scenario at the same viewport, scroll position, data, theme
   and loaded fonts. Use a settled frame. Keep labeled, redacted evidence in
   a scratch directory accessible to the reviewer.
3. Pair screenshots (appearance) with accessibility/text snapshots (structure).
   Record actions actually executed, observed results, focus/labels and relevant
   console errors. Mark other interactions **unverified**: seeing a button
   doesn't show that it works.
4. Inventory captures by scenario: changed, new, removed or unchanged. Check
   unexpected omissions and any unchanged image where a change was expected.
   A missing capture isn't proof that a page was removed.
5. Delegate once to `ui-reviewer` with a fresh packet: goal, relevant diff,
   expected states, evidence paths and action results. Ask for findings on
   visible state, clipping, overlap, text readability, overflow and behavior.
   Have the reviewer inspect the images directly, cite evidence per scenario,
   and report gaps without editing or delegating.
6. After fixes, recapture the affected scenarios and request at most **one
   targeted re-review** from `ui-reviewer`. Stop there, even if issues remain.

Report **PASS**, **REVISE** (observed defect), or **NOT VERIFIED** per scenario,
with evidence paths, executed/unverified interactions and remaining gaps.
Call out missing baselines, browser access, captures or image capability.
Without a baseline a before/after claim is NOT VERIFIED; without inspectable
visual evidence or the independent reviewer there is no visual PASS.
