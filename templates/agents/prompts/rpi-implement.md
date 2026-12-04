---
schema_version: 2
kind: procedure
phase: implement
description: Execute approved cohesive outcomes with bounded context.
---

# Implement

Run sdd check ID --phase implement. Resolve a missing/stale approval against the actual user authorization.
Select a pending task whose dependencies are done; light changes may execute directly from acceptance.
Use the current task packet or load it with sdd context ID --phase implement --task T01. Inspect drift before editing;
revise the scope if behavior changed. Discover extra skills on demand.

State the intended outcome. Implement the scoped behavior and tests together.
Inspect existing code and read additional references when needed; record why additional context matters.
Check affected callers/contracts and the planned regression baseline before editing shared behavior.
After the focused change, run the relevant consumer/integration regressions; a passing isolated unit test is insufficient when callers are affected.
Do not adjust expected behavior simply to make tests pass.
Follow quality.tdd and use small regression/TDD cycles when applicable; preserve useful RED/GREEN run references.
Read quality.md for strategy details. Do not claim test-first practice solely from final green tests.

Mark a task [x] only after checking its verify condition with observable evidence. Open-task notes are
Situação: em andamento / Status: in progress, or Situação: verificação externa pendente / Status: pending external
verification with actor and reason; remove them on completion/cancellation and never generate [/] or [>].
Resume from SPEC/TASK, dependency states and current validation. Use a task's Notas/Notes only for a non-obvious
blocker or next action, replacing stale text; notes never change requirements or prove completion or tests.
Link local receipts instead of logs; keep a legacy STATE file, reading it only if needed.

In step (the default for new projects), implement and verify one task, then stop for review unless the user
authorized more tasks or all tasks in this scope; then do not stop between them. Plan approval alone does not
override step. Ask when behavior, scope or permissions materially change.
Use partial verification for early feedback. Consolidate lasting capability contracts before final verification.
If only external verification lacks access, finish available implementation/local checks and prepare sdd handoff ID.
Keep external verification deferred explicitly; do not ask the user to perform risky production actions just to close the spec.
