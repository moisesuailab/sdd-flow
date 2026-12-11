# Changelog

## 3.4.9 — 2026-12-10

- A task's note field can be written in the singular, `Nota` or `Note`, and the `Situação`/`Status` line tolerates one final period and surrounding spaces. Before, either made the CLI reject the whole spec, and `sdd status` reported it invalid until the line was edited by hand: they were the cause of every one of the 8 unreadable specs in 120 Haiku runs with 3.4.8 (6 a `Nota` field, 2 a final period). The 3 unreadable specs of the latest run without the CLI, all with `Nota`, now read. When the CLI rewrites a file (`sdd revise`, a migration) it writes `Notas:`/`Notes:` and the state without the period; notes are outside the scope and verification fingerprints, so approvals and verifications stay current.
- The error for any other text in the status line now names the task, quotes the first 60 characters of that text, lists the two accepted states and says that blockers go to the task notes. It is still an error: text after the state, or a state on a `[x]` or `[-]` task, is not accepted.
- An oversized context packet now says what to do with it. In `budget_mode: warn` the warning tells the agent to continue with the packet and that the budget is the user's setting: it mentions the size and lets the user decide, and does not drop skills the task needs or edit `config.yaml` just to make the packet fit. It no longer suggests `--task` when one is already selected. `sdd context --inspect` carries the same note when the overflow is only advisory, and its last suggestion, like the `strict` refusal, now says that raising `--max-bytes` or `context.max_bytes` is the user's decision. Before, the warning only suggested ways to shrink the packet and the inspection showed `fits_budget: false` with nothing saying it was advisory; in a field report an agent unbound skills to make a packet fit and then raised the limit on its own. A packet that fits its budget does not change; an oversized one grows by about 160 bytes.
- The implement prompt now says how to check a task: `sdd verify ID --scope partial`, where criteria covered by a task that is still open read `not_run` and marking the task does not call for another run; plain `sdd verify` is the final check once every task is `[x]`, and after it task status and evidence stay as they are (Notes do not count). Before, agents ran the final check before marking the task (`Task is unfinished`) or guessed options such as `--task` and `--check`, and a status or evidence edit after a passing final check made the recorded verification outdated, so they verified again. In 32 Haiku runs per arm over four kinds of request, runs with a failed `sdd verify` attempt went from 25 to 0 and `sdd verify` calls per run from 2.7 to 2.0, with the authorized tasks marked as often or more (31 against 26 of 32) and no run doing more than asked. Agents still verify once more after marking in about half of the single-task runs, because a partial run reads `not_run` until the task is marked.
- `agents/SETUP.md` asks to set `context.max_bytes` for the model and harness in use, below the size at which the tool stops showing a whole command output (some tools show only a short preview or cut the middle and save the rest to a file), and says that after setup it changes only when the user asks. `docs/architecture.md` adds that a packet that fits the budget can still reach the model in part, and that referencing only the needed sections and tasks keeps it whole. `docs/distribution.md` adds an optional Claude Code permission rule (`permissions.ask` on `Edit(/agents/config.yaml)`) that makes the tool ask before that file is edited. The approval already goes stale when a skill, `autonomy` or `checks` changes, but not when `context` or `privacy` does.
- Upgrade note: from 3.4.8, `sdd update` changes `agents/prompts/rpi-implement.md` and, while the project still has it, `agents/SETUP.md`; a locally edited file is reported as customized and kept, and a deleted `SETUP.md` does not come back. Approvals, verifications and adapters need no refresh. The implement packet grows by 225 bytes, and in specs approved before the update it carries the advisory warning `Context references changed (1)` until the context is reviewed or the scope approved again; `sdd check` stays valid and the packets of the other phases do not change.
- These are instructions and a parser change, measured in Claude Code and, with a local model, in OpenCode, with a packet 19% over its budget. Asked whether a task was ready and to resolve what blocks it, Sonnet edited the spec's skills to make the packet fit in 2 of 8 runs with the old text, which left the approval stale, and in 0 of 8 with the new one (a small sample). Haiku did so in none of 80 runs. Implementing the task with `/sdd-implement`, Haiku finished it in 20 of 20 runs with the old text and 19 of 20 with the new one, and its final report mentioned the budget in 3 and 14 of 20. No run raised `context.max_bytes` unasked. The permission rule refused an explicit edit of the file in 3 of 3 runs and let normal implementation through. In OpenCode with Gemma 4 12B no run edited skills, the spec or `config.yaml` with either text (0 of 8), and the report mentioned the budget in 2 of 4 runs with the new text against 0 of 4. When a tool showed only part of a long packet, the warning text made no difference: Gemma silently missed a rule buried in a long referenced document in 20 of 20 runs once OpenCode cut the middle, with the old, the new and a third wording, against 0 of 8 with the packet whole and 0 of 6 with only its section referenced. The verification-order sentence was not measured on Gemma, and the clearer status error was not tried on a model.

## 3.4.8 — 2026-12-09

- The implement prompt no longer repeats what `agents/RULES.md` already carries in every packet: the evidence needed before marking a task done, not changing an expectation to fit a failing implementation, removing a status note on completion, and running all or named tasks without stopping between them. It points to `agents/RULES.md` for task state and autonomy, and tells a model without a packet to read that file before editing, which is how a harness without the CLI reaches the prompt. The implement packet goes from 12,018 to 11,744 bytes in the test project; the other packets do not change.
- The prompt now describes the `Situação`/`Status` line of a task as only the state, with blockers going to the task notes. Before, models sometimes wrote text after the state, and the CLI rejects such a line, so `sdd status` reported the whole spec as invalid until the line was edited by hand.
- Upgrade note: from 3.4.7, `sdd update` changes `agents/prompts/rpi-implement.md`; a locally edited file is reported as a conflict and kept. Approvals and verifications stay current and adapters need no refresh. Specs with an instruction baseline may report advisory context drift.
- These are instructions, not checks, and they were measured only in Claude Code. Without the CLI, runs read `agents/RULES.md` before editing in 28 of 28, against 4 of 25. With the CLI, Haiku left a spec that `sdd status` could read in 78 of 80 runs, against 70 of 90, and marked exactly the authorized tasks as often as before (60 of 80, against 67 of 90); no run did more than it was asked. The 12B local model was not run for this release, and a model that has no CLI to report the error can still write a bad status line.

## 3.4.7 — 2026-12-08

- `sdd doctor` and `sdd privacy` read indexed files in batches instead of starting one Git process per file. Before, the privacy step of `sdd doctor` could stay silent for several seconds on an ordinary project, which looked like a hang: 30 to 40 ms per workflow file (`agents/`, `docs/`, adapter folders) on Windows. What is reported does not change.
- Upgrade note: from 3.4.6, `sdd update` changes only the version recorded in the installation inventory and `sdd harness` changes nothing. Packets, prompts and adapter text are the same, and approvals and verifications stay current.

## 3.4.6 — 2026-12-07

- The validate prompt says what to record when the review finds an unmet criterion: only the partial scope, because a final pass would record that criterion as accepted. Before, a model could report a defect and still record a passing final verification, which closure then accepted. Only the validate packet grows, by 111 bytes.
- Upgrade note: from 3.4.5, `sdd update` changes `agents/prompts/rpi-validate.md`; a locally edited file is reported as a conflict and kept. Approvals and verifications stay current and adapters need no refresh. Specs with an instruction baseline may report advisory context drift.
- This is an instruction, not a check: the CLI cannot know whether a review happened. It worked with Claude models in Claude Code and had no clear effect on the 12B local model tried. When the review leaves a real doubt, a model may now record a partial run and ask before the final one. Read the report before closing.

## 3.4.5 — 2026-12-07

- `sdd init` and `sdd update` refuse an `agents/config.yaml` that is not an sdd-flow schema 2 config when the project has no installation inventory, and stop before writing anything. Before, the install kept the other file and every later command failed with "Unsupported config schema_version". Every sdd-flow config since 2.0.0 is schema 2 and a project with an inventory is not checked, so existing projects are unaffected. To use sdd-flow there, move the other file and run the command again.
- `sdd doctor` warns when the phase commands or the workflow skill of an installed Claude Code or OpenCode adapter differ from the text this CLI generates, for example `claude-code: 5 adapter files differ from this CLI version; rerun sdd harness claude-code`. It compares text, not version numbers, so a release that leaves them unchanged raises no warning. A file with local edits keeps its own warning.
- Document how to stop the model from loading the generated skill or commands on its own without editing generated files (`docs/distribution.md`): `skillOverrides` in Claude Code 2.1.129 or newer, and permission rules on the `skill` action in OpenCode. A refresh with `sdd harness` changes files outside `agents/` and can make a saved verification outdated.
- Upgrade note: from 3.4.4, `sdd update` and `sdd harness` change no file, and packets, prompts and adapter text are the same. From 3.4.3 or earlier, `sdd doctor` now reports the five phase commands of an installed adapter; refresh them with `sdd harness <name>` and, if `sdd status ID` then recommends `verify`, run `sdd verify ID`.
- The new check compares the phase commands and the skill only. OpenCode's permission rules come from its documentation and were not tried in a session.

## 3.4.4 — 2026-12-06

- Warn before the two steps that need the user. An implement packet for a scope without a current approval now says that running the phase is not approval: do not edit, ask the user to approve and give the name to record, then wait. A close packet for an open change says that running the phase does not authorize closing. `sdd status ID` adds `record_approval` while the scope waits for approval, because some models wrote the approval into `change.yaml` by hand, which the CLI never accepted. Packets grow by 300 bytes (implement without approval) and 284 bytes (open close); other packets are unchanged.
- `sdd approve` and `sdd close` refuse a `--by` that is a role or tool label and record nothing: `user`, `the user ...`, `me`, `human`, `agent`, `assistant`, `system`, `automated`, `Revisor`, `ChatGPT`, their Portuguese equivalents and local model names followed by `local` or a number, such as `Gemma 4`. The error asks the agent to request the user's authorization and name and not to take one from paths or accounts. A missing `--by` now says nothing was recorded and gets the same instruction. Approvals and closures already recorded stay valid. Names such as `Reviewer` or `Responsável`, an account name and a bare model name are still accepted.
- Mark a recorded verification as a past run. `.sdd/verification.json` and `VALIDATION.md` say so. When code, configuration or contract changed after a passed or limited run, validate and close packets show `current: false` with a warning, `acceptance_verified` is false and `sdd status ID` reports `verification: outdated`. Closure still requires a current receipt.
- Native phase commands: a command that is the user's first message says the session is already new and not to ask where to run the phase. After other work in the conversation, the phase switch still waits for the user's answer.
- Upgrade note: from 3.4.3, `sdd update` changes no file, and approvals and closures recorded under any name stay valid. The phase commands change only when an installed Claude Code or OpenCode adapter is refreshed with `sdd harness <name>`; `sdd doctor` does not report them as outdated. If `sdd status ID` then recommends `verify`, run `sdd verify ID`.
- The CLI cannot know who authorized or block edits. In 48 local-model replays of a "yes" without a name (closure, approval to verify, approval to implement), 7 used the account name or the model's name instead of asking; none recorded `user`. Check the recorded actor.

## 3.4.3 — 2026-12-05

- Reject copied attribution placeholders before anything is recorded: `NAME`, `USER` or `NOME` in `--by`, and `REASON`, `TEXT`, `MOTIVO` or `TEXTO` in `--reason`, also when written inside angle brackets. Other values, including lowercase `user`, are accepted.
- Treat a scope approval recorded with one of those actor placeholders as missing or stale. Its history is kept; approve the scope again with the responsible person's name.
- Detect Stripe secret and restricted keys (`sk_live_`, `sk_test_`, `rk_live_` and `rk_test_`) in `sdd privacy` and packet redaction. Publishable `pk_` keys are not matched.
- The Git privacy report states that unstaged changes and untracked files are not inspected.
- The missing-approval error tells the agent to ask the user and wait unless the scope is already authorized, and no longer shows `--by NAME`.
- Shorten the spec management rule and remove copyable `NAME`, `REASON` and `TEXT` examples from the rules, the plan and close prompts, the quick start and the revision example. `agents/RULES.md` goes from 6,662 to 6,377 bytes.
- Upgrade note: from 3.4.2, `sdd update` changes `agents/RULES.md`, the plan and close prompts and `QUICKSTART.md`; a locally edited file is reported as a conflict and kept. Specs with an instruction baseline may report advisory context drift; approvals recorded with a real name stay current. Refresh an installed Claude Code or OpenCode adapter with `sdd harness <name>`; if `sdd status ID` then recommends `verify`, run `sdd verify ID`. A tracked live or test key now makes `sdd privacy` fail, including in CI.
- The CLI cannot require a real name: generic or invented values are accepted, and local-model runs recorded `user` or other invented names when the user gave none. Check the recorded actor.

## 3.4.2 — 2026-12-04

- Shorten the essential rules and the plan and implement prompts. `agents/RULES.md` goes from 7,920 to 6,662 bytes (7,417 in 3.4.0), the plan prompt from 6,670 to 5,777 and the implement prompt from 3,448 to 2,546.
- When the harness and permissions allow it, agents are told to delegate focused work, such as exploration, specific questions, reviews or test runs, to as many subagents as useful. The main conversation keeps task status, verification and user questions, delegation widens no authorization, and each new phase still uses new child sessions.
- Agents are told to rename, move, archive or remove specs only with `sdd` commands, previewing with `--dry-run`, and never to move or delete spec folders themselves.
- When asked to record a credential in a shared artifact, agents are told to write the environment variable name, never the value.
- Plan packets list the configured check names in `configured_checks`. The plan prompt example uses a `<configured check name>` placeholder in place of `unit`, which a local model copied into new plans.
- Version 3.4.1 was not published to npm; this release includes its changes.
- Upgrade note: from 3.4.0, `sdd update` changes `agents/RULES.md` and the research, plan and implement prompts; a locally edited file is reported as a conflict and kept. Specs with an instruction baseline may report advisory context drift; scope approval remains valid. Refresh an installed Claude Code or OpenCode adapter with `sdd harness <name>`; if `sdd status ID` then recommends `verify`, run `sdd verify ID`.
- The CLI does not enforce these instructions. In local-model runs a "continue here" given before the question was still followed, and some requested credentials were still written. Open a new session for each phase when the separation matters, and keep credential values out of the conversation.

## 3.4.1 — 2026-12-04

- Switching phases in an ongoing conversation takes an explicit answer to the agent's own question about that next phase; a preference or request made earlier, such as "continue here with Plan", does not count. The research and plan prompts now tell the agent to end its report with that question, in the user's language; after planning, any pending scope approval is asked in the same message.
- When the user chooses a new session, the agent gives them the spec ID, next phase and task ID when applicable. Each delegated phase starts a fresh child session, and a child is resumed only to continue work within its own phase.
- Upgrade note: `sdd update` delivers the new guidance. Specs with an instruction baseline may report advisory context drift; scope approval remains valid. Refresh an installed Claude Code or OpenCode adapter with `sdd harness <name>`; if `sdd status ID` then recommends `verify`, run `sdd verify ID`.
- The CLI does not enforce phase confirmation and a model may still continue without asking. Open a new session for each phase when the separation matters.

## 3.4.0 — 2026-12-03

- Ignore `.git` metadata in local skill discovery, verification and filesystem privacy scans. Skill files and resources still bind verification receipts.
- Audit the exact indexed commit for submodules under `agents/skills/` and `docs/` using locally available Git objects. Incomplete audits preserve other findings and report conflicted index entries once. `sdd privacy` fails and `sdd doctor` warns while project checks continue.
- Read the correct index for a project in a subdirectory or linked worktree, including when a Git hook supplies a temporary index, a Windows path uses short (8.3) names, or a case-insensitive checkout spells the project folder differently from the index. Staged inspection includes file type changes, sensitive filenames, `.npmrc` and `.gitmodules` elsewhere in the repository.
- Reuse the rendered context when no redaction or warning changes it, and compute the document-size breakdown on inspection or strict budget failure. Context output is unchanged.

## 3.3.0 — 2026-12-02

- Diagnose a present mutation lock with `sdd doctor`; use `--summary` for errors and warnings without the detailed report. Git-backed skills under `agents/skills/` report how to use ordinary skill files, and the privacy scan rejects indexed skill gitlinks.
- Show file creates and updates and whether the adapter inventory would change in `sdd harness NAME --dry-run`. A no-op refresh leaves the inventory bytes intact.
- Reuse catalog and privacy configuration reads when building a context packet. Packet selection, context drift and verification fingerprints are unchanged.
- Add `sdd impact FILE [--section HEADING] [--dependents]` for read-only review of declared file links in active changes, with task, acceptance and configured check IDs where available. Report missing files while retaining declared links, and accept relative Windows paths with backslashes.
- Reinforce phase confirmation, the `step` stopping point and packet loading in the portable `AGENTS.md` entry point. Updating a checkout's managed entry point can require a new verification receipt while preserving scope approval.

## 3.2.4 — 2026-12-02

- Document optional native multi-agent implementation with task-scoped context, separate worktrees, and coordinator-owned task status and verification. Describe how to resume interrupted work and clean up its test resources safely.
- Skip regular Git metadata files named `.git` in source snapshots so initialized application submodules can be verified and closed. Changes to checked-out submodule source still make receipts stale. Keep skills as ordinary files under `agents/skills/`; Git submodules and nested Git clones there are still unsupported.
- Native phase commands reiterate when to wait for the user's session choice and require a verification receipt to report formal validation. Refresh installed commands with `sdd harness <name>`; if `sdd status ID` then recommends `verify`, run `sdd verify ID` to refresh the receipt.

## 3.2.3 — 2026-12-02

- At each phase transition in an ongoing conversation, agents recommend a new session and wait for the user's choice before starting or delegating the next phase. A new session opened for a specific phase starts or resumes it without repeating the question.
- Upgrade note: `sdd update` delivers the new guidance. Specs with an instruction baseline may report advisory context drift; scope approval remains valid. Refreshing the Claude Code or OpenCode adapter can make a receipt stale if it changes verification inputs. If `sdd status ID` reports `next_action: verify`, run `sdd verify ID` to refresh the receipt.

## 3.2.2 — 2026-11-30

- If the current verification receipt is missing, a fresh `sdd verify` preserves failures from the latest archived run for the same inputs and lifecycle, including when an external check is deferred or a manual observation is omitted.
- Claude Code adapter removal preserves the team's whitespace in `CLAUDE.md`, including indentation and line endings. Adapters installed by earlier versions have no record of what was added, so their removal may leave a few separator lines.

## 3.2.1 — 2026-11-30

- Updates and native adapters recognize managed text across LF and CRLF checkouts. An unrecognized `AGENTS.md` block remains a conflict when its installation inventory is missing.
- New scope approvals normalize project policy line endings, including mixed LF/CRLF. Older approvals with mixed endings can use their matching local snapshot after a checkout changes those endings.
- Adapter refresh recognizes unchanged native commands installed by 1.3.3, preserving custom commands and settings.
- `sdd status ID` recommends `verify` for missing or stale receipts and `recover-verification` for unreadable receipts. Context remains available with recovery guidance; `verify` and `close` identify the damaged file and its run history.
- `sdd init` preserves a project's existing `QUICKSTART.md`. CLI help and the guides now cover setup and upgrades directly from the terminal, including when to verify again.

## 3.2.0 — 2026-11-30

- Context drift (advisory): `sdd approve` now fingerprints the references declared in `change.yaml` (by section when one is selected) and the workflow instructions. `sdd check ID --phase implement` and `sdd context` warn when they change, `sdd context ID --inspect` lists included and omitted references with the reason and what changed, and `sdd context ID --acknowledge --by NAME --reason TEXT` records a reviewed baseline without touching the approved scope. Specs approved before 3.2.0 report `unrecorded` and produce no warnings. For specs approved from 3.2.0 on, a later `sdd update` that changes managed prompts or rules is reported as drift until it is reviewed or acknowledged.
- Task-scoped references: `tasks: [T01]` on `context`, `sources`, `capabilities`, `decisions` (key `path`) and `skills` (key `name`) entries narrows a task packet. Shared rules and policies stay common, and `sources` remain in research/plan packets and available on demand elsewhere.
- Context audit (opt-in): `sdd context ID --record` stores document paths and hashes, never bodies, in local history and prints a context ID. `sdd verify ID --context-id ID [--reviewed-path FILE --by NAME]` links packets to the receipt and reports whether scope, declared references and phase instructions still match. A diff review is a reviewer declaration, not captured agent activity.
- `sdd status ID` reports `next_task` and `next_action` from approval and dependencies. Native `/sdd-<phase>` commands accept a task ID, and the entry point tells agents to reload their packet after compaction or a handoff.
- Verification is stricter: a passing automated check no longer marks a criterion as passed while a task that covers it is still open (it is reported as `not_run` with the waiting tasks), `acceptance_verified` is true only for a passed full verification, and closure records the same value.
- Compatibility: scope digests and verification inputs are unchanged, so approvals and receipts from 3.1.x stay current, and string references keep working.

## 3.1.1 — 2026-11-29

- Documentation only: the 3.1.0 upgrade note now recommends `sdd approve ID --by NAME` followed by `sdd verify ID` (task states are kept) and warns against `sdd revise` for a digest change caused only by the parser, because `revise` reopens completed tasks. 3.1.0 packages shipped the earlier wording. No code changes.

## 3.1.0 — 2026-11-29

- `sdd doctor` shows progress messages on stderr when run interactively (never with `--json` or redirected output, so reports stay byte-identical), reports a Git hang as an error after 15 s instead of blocking, and reads each spec manifest once per run, which removes repeated parsing on projects with many active/archived specs. `sdd privacy` keeps no time limit.
- Readable specs: a field value (Verify, Evidence, Notes, Covers…) may continue on indented lines below it; the lines are joined with a space and no longer leak into the task title or requirement description.
- Upgrade note: a spec approved before 3.1.0 whose SPEC.md/TASK.md has an indented continuation line after a field was previously read as part of the title, so its approved digest changes. `sdd check ID --phase implement` then reports a stale approval once. Review the scope and record it again with `sdd approve ID --by NAME`, then run `sdd verify ID` to refresh the receipt; task states are kept. Do not use `sdd revise` for this: it would reopen completed tasks although the scope did not change. Closed specs are unaffected until they are reopened, and specs without such lines are unaffected.

## 3.0.3 — 2026-11-23

- Setup guide: create project skills whenever the stack and documented decisions give concrete, useful guidance (commands, paths, conventions, checks), even before code exists, grounded in observed facts or documented decisions; no invented decisions, no minimum number of skills, and still no generic skills. Guidance only; it reaches new installations, and existing projects only while they still have agents/SETUP.md (the guide is normally removed after setup and `sdd update` does not recreate it).

## 3.0.2 — 2026-11-23

- Agents now confirm a new spec's name and scope before creating it (unless creation is already authorized, including a bounded set the user requested). Creating a spec never approves its implementation scope. Guidance only: the CLI does not enforce it, and `sdd update` delivers it through the managed RULES.md and intake prompt.

## 3.0.1 — 2026-11-23

- Create lean spec/research/task skeletons without filling instructions or marker legends; keep drafting guidance in phase prompts and clean drafts before approval without rewriting existing specs.

## 3.0.0 — 2026-11-22

- Remove quadratic scanner searches/repeated line-prefix counting; distinguish ordinary requirement prose from assigned credentials and test adversarial inputs in a bounded process.
- Keep only selected skill metadata in context, deduplicate task-selected documents and avoid duplicate bodies in CLI JSON.
- Ignore stale .gitignore source templates while preserving canonical ignore merging; exclude local delivery/validation reports from npm documentation.
- Generate readable Markdown requirements, acceptance and visible task markers with small metadata; retain YAML schema 2 reading.
- Use only [ ]/[x]/[-] in new task rendering, with short open-task Status notes; preserve five logical states and read earlier [/] / [>] artifacts.
- Document reading by phase/need so routine review stays centered on the spec instead of all workflow files.
- Resume from SPEC/TASK with optional short observational Notes; preserve existing STATE files without automatically loading them or creating duplicate checkpoints.
- Exclude observational task notes from scope/verification fingerprints while retaining requirements, task-state and evidence controls.
- Create standard/rigorous research entry points without inventing findings; keep light minimal.
- Keep new runtime receipts/snapshots/evidence in ignored local .sdd/ storage; logs default off.
- Separate local privacy warnings from restrictive sharing checks; preserve local source content, with strict mode opt-in.
- Add a central Git-ignored private working area and explicit --include-private context selection without exposing credential/runtime files.
- Keep distribution exports/private-index inspection restrictive, filter CLI/opt-in logs and preserve private handoff originals with a filtered public guide.
- Avoid copying private instructions into local native adapters; refresh only the recognized earlier stock privacy policy and preserve team customizations.
- Ship ignore rules through a packable template name and verify their effect in the installed tarball.
- Add previewable readable migration with backups, preserved task states and honest reauthorization/reverification.
- Shorten/localize validation and deduplicate user-test prerequisites while preserving immutable local run guides.


## 2.2.0 — 2026-11-21

- Context budget is advisory by default: `context.budget_mode: warn|strict` and `sdd context --budget-mode`. Existing projects without the field now receive oversized packets with a warning instead of CONTEXT_BUDGET_EXCEEDED; set `strict` to keep the old behavior.
- Referenced context/source files may exceed 2 MiB (up to 64 MiB); config, manifests and internal files keep the 2 MiB limit.
- Add `sdd skills migrate [--dry-run]`: adds the required front matter to legacy 1.x skills (backup kept, bodies preserved, description derived from "When to use"). Legacy skills now fail with a message pointing to it.
- `sdd migrate` refuses a spec folder without SPEC.md with a clear error instead of leaving a manifest that breaks `sdd context`.
- Intake/plan guidance no longer treats size alone as a reason to split a spec.

## 2.1.0 — 2026-11-21

- Decouple stable spec identity from directory names and visual numbering; preserve existing schema 2 IDs.
- Add previewable rename/archive/restore/remove operations, recoverable trash and explicit permanent discard.
- Retain compact observed closure summaries and resolve moved structured references without rewriting prior evidence.
- Add optional historical links, localized missing-prerequisite diagnostics and inventory reconciliation; keep required acceptance honest.
- List active specs by default with status --all for archive/trash/retained metadata; isolate malformed unrelated manifests.

## 2.0.1 — 2026-11-20

- Default new projects to step; follow explicit multi-task/all-task authorization as a bounded batch without resetting existing project preferences.
- Redesign README and update usage, migration, format and validation documentation accordingly.
- Add default engineering rules: KISS/Clean Code/YAGNI/DRY/SOLID guidance and no redundant comments or docblocks.

## 2.0.0 — 2026-11-20

Breaking: Node.js 22+, schema 2 artifacts, canonical YAML task state and version-bound scope/evidence.

- Replace fixed-line skill scanning with real YAML metadata and a discovery catalog.
- Add light/standard/rigorous modes and configurable step/batch autonomy.
- Add context, check, approve, evidence, verify, close, reopen, cancel, status, doctor and migration commands.
- Preserve existing entry-point content and customized files; add dry-run, ownership tracking and backups.
- Support manual/inspection evidence, partial verification and stale-input detection.
- Consolidate current knowledge before archival; reserve IDs beyond 999 and across archives.
- Install active Claude Code/OpenCode entry points and export versioned knowledge bundles.
- Retire distributed regex/TTY shell hooks; preserve old project settings for explicit migration review.
- Add automated regression tests, package checks and CI.
- Add body-free context inspection, section-scoped requirement sources and broad-request intake guidance.
- Preserve mandatory project policies, approved scope snapshots, revision impact and individual run receipts.
- Prepare manual OIDC npm publishing with next-first distribution, release identity checks and usage/release guides.
- Clarify the methodology's harness-independent scope and optional session boundaries, without adding an orchestrator.
- Carry a configurable project documentation language in context, preserve UTF-8/diacritics and seed Portuguese artifacts.
- Preserve completed setup on reinitialization with accurate maintenance guidance; add PowerShell testing/release instructions.
- Add required/advisory quality gates, opt-in external checks and project-owned quality policy.
- Record version-bound environment handoffs and safe user-test guides; allow implementation closure with explicit limitations.
- Preserve known observed failures, deferred verification tasks and later real verification without erasing history.
- Strengthen optional BDD/TDD guidance while keeping detailed quality procedures outside default implementation context.
- Make PRD/ADR/design inputs optional, strengthen existing-project baseline adoption and scoped consumer-regression analysis.
- Make the offline installed-package smoke test independent of warmed npm registry metadata caches.
- Restore opt-in legacy reference drafts with init --docs and add selected PRD, system design, design system, ADR and roadmap presets.
- Preserve existing reference files, preflight document collisions and distinguish proposed ADR templates from actual active decisions.

## 1.3.3

Previous public baseline, analyzed at commit d84c62d51d9c566b0f3e8a6279418220e0fc6e8f.
