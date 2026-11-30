---
name: delegation
description: Coordinate substantive research, independent implementation, or nontrivial independent review using the effective available delegation roles.
---

# Delegation for the primary agent

Use direct tools for simple lookups and small edits. Inspect the effective
available-agent set in the current request or `delegation.status`. Choose by
description: `librarian` suits external research, `general` isolated
implementation, and `code-reviewer` independent correctness review when those
roles are available. Custom roles may fit other assignments. Load
`security-review` for security-sensitive changes. A preset is not required.
Do not dispatch an excluded role or substitute for a workflow's required
independent reviewer; report that review as NOT VERIFIED.

Give each child the goal, scope, relevant files or diff, scenarios, evidence
paths inside the workspace and a stopping condition. Redact private material.
Reviewers inspect the packet; the primary agent executes tests, captures
artifacts and applies fixes. Child agents do not coordinate further reviews.

Give implementation children disjoint file ownership and integration contracts.
Keep non-overlapping work on the primary while children run; native completion
notifications announce results. Do not poll, sleep, or duplicate assignments.
Reuse the returned sessionID for follow-ups to the same assignment and pass
fresh evidence after changes. A location change can exclude an existing child;
do not rename its role to bypass that restriction.

Verify actual child findings, code and test evidence before integrating results.
Distinguish completed work from unsupported claims and missing evidence. Keep
the native role/model preferences unless the user explicitly requests a model.
