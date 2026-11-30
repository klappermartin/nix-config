---
name: delegation
description: Coordinate bounded research, implementation, or independent review using the effective Pi directory-scoped roles.
---

Call `delegation_status` to inspect the current roles, model preferences, sources
and errors. This is the authoritative available set, including an empty set.
Assign substantive independent work through `subagent`; specify the role and a
bounded prompt with objective, file ownership, evidence and validation criteria.
Do simple lookups and small edits directly.

Children run in the background and notify on completion. Do not poll, sleep or
duplicate their work. Reuse the returned `sessionID` for follow-ups. A continuation
preserves the role/model and is rejected when that role has become excluded.
An explicit model can override a role preference only for a new child; it cannot
bypass provider policy. Unsupported OpenCode `#variant` references require an
explicit Pi-compatible model selection.

The coordinator owns integration and evidence collection. Reviewers inspect
bounded source or rendered evidence and report back without delegating. Missing
required reviewers or evidence mean **NOT VERIFIED**. Do not substitute a
different role or the coordinator's own verdict for required independent review.
