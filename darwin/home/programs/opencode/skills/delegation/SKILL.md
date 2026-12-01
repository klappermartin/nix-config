---
name: delegation
description: Coordinate substantive research, independent implementation, or nontrivial independent review using native OpenCode subagents and permissions.
---

# Delegation for the primary agent

Use direct tools for simple lookups and small edits. Native subagent permissions
control which roles this primary may launch; the agent catalog only describes
the roles. Inspect native configuration and the current session's permission
decisions when availability is unclear. Choose by description:
`librarian` suits external research, `general` isolated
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
fresh evidence after changes. Native continuation may change a child's role;
use a fresh child for a different role or after changing workflow/location
restrictions, rather than relabeling an old assignment.

Verify actual child findings, code and test evidence before integrating results.
Distinguish completed work from unsupported claims and missing evidence. Keep
the native role/model preferences unless the user explicitly requests a model.
