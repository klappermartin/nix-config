---
name: delegation
description: Coordinate substantive research, independent implementation, or a nontrivial code review when a selected preset calls for delegation.
---

# Delegation for the primary agent

Use direct tools for simple lookups and small edits. For substantive external
research delegate to `librarian`; for substantial implementation that can be
isolated, delegate to `general` with explicit file ownership. Use a
`code-reviewer` when an independent correctness check is warranted. Load
`security-review` for security-sensitive changes. Avoid duplicate assignments.

Give each child the goal, scope, relevant files or diff, scenarios, evidence
paths inside the workspace and a stopping condition. Redact private material.
Reviewers inspect the packet; the primary agent executes tests, captures
artifacts and applies fixes. Child agents do not coordinate further reviews.
