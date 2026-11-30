<!-- sdd-flow:start -->
## SDD Flow

For a known change, load `sdd context SPEC_ID --phase PHASE` with `--task TASK_ID` when applicable.
Use `sdd status SPEC_ID` for `next_task` if needed. The packet already includes rules, policies, map and phase procedure.
Reuse it in the same phase/task; refresh it before continuing after compaction, handoff or a new session.
Use summaries to locate work and the refreshed packet for current workflow rules.
Follow actual user authorization and tool permissions.

For intake or if the CLI is unavailable, read agents/RULES.md, agents/PROJECT.md and agents/POLICIES.md.
See agents/AGENTS.md for phase navigation, agents/SETUP.md for setup, and agents/prompts/intake.md for broad requests.
<!-- sdd-flow:end -->
