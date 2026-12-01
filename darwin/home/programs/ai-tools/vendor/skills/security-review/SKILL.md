---
name: security-review
description: Coordinate a bounded independent defensive static review of supplied security-sensitive source, configuration, or diff evidence.
---

# Security review coordinator

Check that `security-reviewer` is in the effective available-agent set before
dispatch. If unavailable, report the missing independent review as **NOT VERIFIED**.
Do not substitute another role or override selection to obtain a pass.

1. Identify the supplied target and security expectation. Prepare a small
   packet containing only the relevant diff or excerpts, file/symbol/line
   references, and supplied caller, configuration or test context. Redact
   secret values. If the target is missing, ask for it rather than widening
   scope or searching for vulnerabilities elsewhere.
2. Delegate **once** to the independent, read-only `security-reviewer` with
   that packet and a bounded question (for example, “Does this handler check
   ownership before reading the record?”). Ask for defensive static review of
   the supplied source evidence only. Do not pass this coordinator workflow
   on to the reviewer or request further delegation. Neither participant
   executes the target, probes systems, reproduces vulnerabilities, develops
   exploits or supplies payloads.
3. Check findings against the packet. For each, cite the file and line,
   preconditions, trust boundary, affected decision or data flow, missing
   safeguard, and impact. This source-level reasoning is the evidence for
   reachability. If a caller or configuration is unknown, report the missing
   link as uncertainty. Give the smallest defensive fix and a suggested
   regression assertion; add a CWE classification when it clarifies the issue.
4. Report the reviewed scope, verdict and blocking findings first, followed by
   residual risks. Use **BLOCK** for a supported blocker, **PASS WITH FINDINGS**
   for supported nonblocking issues, **PASS** for a completed scoped review
   with none, or **NOT VERIFIED** if evidence or independent review was
   insufficient. A static review is not runtime validation.
