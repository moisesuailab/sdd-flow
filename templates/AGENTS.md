<!-- sdd-flow:start -->
## SDD Flow

**Stay in the current phase.** Before switching phases in this conversation, recommend a new session,
ask where to continue, and wait for the answer, even if the next phase was already requested.
Start directly in a new session opened for the requested phase.

For a known change, run `sdd context SPEC_ID --phase PHASE` before working. Use `sdd status SPEC_ID`
for `next_task` if needed and pass `--task TASK_ID` when applicable.
The packet already includes rules, policies, map and phase procedure.
In `step`, verify and record one task, then stop for review unless the user authorized more tasks.
Reuse it in the same phase/task; refresh it before continuing after compaction, handoff or a new session.
Use summaries to locate work and the refreshed packet for current workflow rules.
Follow actual user authorization and tool permissions.

For intake or if the CLI is unavailable, read agents/RULES.md, agents/PROJECT.md and agents/POLICIES.md.
See agents/AGENTS.md for phase navigation, agents/SETUP.md for setup, and agents/prompts/intake.md for broad requests.
<!-- sdd-flow:end -->
