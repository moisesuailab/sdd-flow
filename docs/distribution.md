# Adapters and distribution

## Shared knowledge

Maintain the core procedures once under templates/agents/.
The adapters generate thin native commands and a workflow skill with shared references.
Exported bundles carry the MIT license and explicit prerequisites.

Skills use the public Agent Skills name/description format.
Other workflow front matter is internal metadata; arbitrary schema fields are not automatically
understood by Claude Code or OpenCode.

## Local native entry points

~~~sh
sdd harness claude-code
sdd harness opencode
~~~

Claude Code: .claude/commands/sdd-*.md, .claude/skills/sdd-flow/ and a managed CLAUDE.md block.
OpenCode: .opencode/commands/sdd-*.md and .opencode/skills/sdd-flow/.
Slash commands: /sdd-research, /sdd-plan, /sdd-implement, /sdd-validate, /sdd-close.
Project-specific skills remain canonical in agents/skills/ and are discovered through sdd skills list;
the workflow skill directs the agent to load selected bodies.

Installations preserve unrelated command files and existing settings.
Removal preserves project text and whitespace around the managed `CLAUDE.md` block. Older installs may leave
separator lines when the inventory does not record which whitespace the adapter added.
These adapters install knowledge entry points, not a sandbox or permissions policy.
Use the tool's native controls to enforce execution permissions.

## Automatic loading and refresh

The model may load the generated skill on its own, and in Claude Code the phase commands as well.
Do not edit the generated files to change that: `sdd harness` stops on a file with local edits.
Use the tool's own controls instead. In Claude Code 2.1.129 or newer (older versions ignore it), `skillOverrides`
in `.claude/settings.local.json` (or the `/skills` menu) sets each name to `on`, `name-only`, `user-invocable-only`
or `off`. `{"skillOverrides": {"sdd-flow": "user-invocable-only", "sdd-plan": "off"}}` hides the skill from the model
while keeping `/sdd-flow`, and removes `sdd-plan`. OpenCode controls skills with permission rules on its `skill` action.

`sdd doctor` warns when an adapter's commands or skill differ from the installed CLI version.
Rerun `sdd harness <name>`, previewing with `--dry-run`. The files live outside `agents/`, so a refresh can make
a saved verification outdated, and `sdd status ID` then asks for `sdd verify ID`.

## Optional: ask before changing project settings

An agent can edit `agents/config.yaml` like any file, and the CLI cannot tell who asked. A change to `approval`, `autonomy`,
`checks`, `verification` or `quality`, or to the skills, capabilities, decisions, context and sources of a change, makes the
scope approval stale. `context` and `privacy` are not part of it, so the budget and the private paths change without a trace
in the approval. To make the tool ask first, use its own permission rules. In Claude Code, in `.claude/settings.json`:

~~~json
{ "permissions": { "ask": ["Edit(/agents/config.yaml)"] } }
~~~

`Edit` rules cover every built-in file-editing tool, and a run that cannot answer the question is refused. Shell commands
that open the file themselves are not covered; the tool's sandbox is the control for that. OpenCode has permission rules on
its `edit` action, and their syntax differs between its major versions: use the permissions page of your version. This
recipe was tried in Claude Code only.

## Export a directory

~~~sh
sdd export claude-code --out packages/claude-code
sdd export opencode --out packages/opencode
sdd export agent-skills --out packages/portable
~~~

The output directory must not exist. Export paths stay inside the project and cannot traverse symlinks.
Claude Code exports .claude-plugin/plugin.json and skills/sdd-flow/.
OpenCode exports .opencode/skills/sdd-flow/ for copying into a project.
Agent Skills exports skills/sdd-flow/ for clients that support that format.
All bundles require Node.js 22+ and a separately installed sdd-flow 3.x CLI for readable artifacts.
No model, account, API credential or specific application stack is embedded.
Local harness installation follows privacy.local_mode; distribution export is a separate, restrictive sharing operation.
It rejects declared private source files and recognizable credentials before creating the output directory.
Local native references use a pointer to the authorized original instead of copying declared private or credential-like
instructions into another directory. This avoids losing their classification during local adapter generation.

For a local Claude Code smoke test, use the official --plugin-dir support with the exported directory
in an environment where Claude Code is installed. Export does not publish to a marketplace.
OpenCode JavaScript plugins have a separate runtime API; a portable knowledge skill should not
be described as a tested JavaScript plugin.

## Compatibility evidence and release work

Automated tests verify generated layouts, front matter, references and preservation behavior.
A real interactive invocation in each target tool/version is still required before claiming
runtime compatibility for a release. Record versions and outcomes in the release checklist.

Public references consulted on 2026-11-20:
- https://agentskills.io/specification
- https://code.claude.com/docs/en/plugins-reference
- https://code.claude.com/docs/en/skills
- https://opencode.ai/docs/skills/
- https://opencode.ai/docs/commands/

Future marketplace packaging can reuse these exports and add marketplace metadata.
Publish versioned bundles and release notes; avoid maintaining divergent copies of the procedures.
