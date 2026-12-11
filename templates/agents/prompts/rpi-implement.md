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
If no packet is available, read agents/RULES.md before editing.

State the intended outcome. Implement the scoped behavior and tests together.
Inspect existing code; consult extra references when needed and record why. Before editing shared behavior,
check affected callers, contracts and the planned regression baseline. Run consumer/integration regressions
afterward; passing unit tests alone do not cover affected callers.
Follow quality.tdd and use small regression/TDD cycles when applicable; preserve useful RED/GREEN run references.
Read quality.md for strategy details. Do not claim test-first practice solely from final green tests.

Resume from SPEC/TASK, dependencies and current validation. Follow agents/RULES.md for task state and autonomy.
A Situação/Status note is only em andamento or verificação externa pendente (in progress or pending external verification), with no other text; put blockers in Notes. Keep the deferral actor and reason;
never write legacy [/] or [>]. Task Notes hold only current, non-obvious blockers or next actions, never requirements
or evidence. Link local receipts instead of logs. Preserve legacy STATE; read it only if needed.

In step, verify one task and stop for review unless the user explicitly authorized more. Plan approval alone does not override step.
Ask when behavior, scope or permissions materially change.
Check a task with sdd verify ID --scope partial: criteria covered by an open task read not_run, and marking the task does not call for another run. Plain sdd verify is the final check once every task is [x]; after it, change no task status or evidence (Notes are free). Consolidate lasting capability contracts before final verification.
If only external verification lacks access, finish available implementation/local checks and prepare sdd handoff ID.
Keep external verification deferred explicitly; do not ask the user to perform risky production actions just to close the spec.
