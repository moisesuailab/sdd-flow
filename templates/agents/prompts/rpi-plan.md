---
schema_version: 2
kind: procedure
phase: plan
description: Define scoped requirements, acceptance and cohesive tasks.
---

# Plan

Read the actual sources, applicable current capability contracts and code. Run sdd context ID --phase plan when available.
Use the change mode from change.yaml. Resolve only ambiguities that affect behavior or scope; state routine technical assumptions.
For a multi-feature request, follow intake.md and propose cohesive linked deliveries. An oversized context packet alone
does not justify splitting a spec; narrow it by task or section first.

## Contract and readable tasks

New specs use format: markdown with small front matter (schema_version, artifact, id, format, language).
Write requirements, acceptance and tasks in the Markdown body, not in YAML arrays or a second state table.
Keep the format of existing schema 2 files unless conversion was requested. The CLI parses this structure; IDs may be bold or plain.

SPEC.md example (fill real requirements and configured check names):

~~~markdown
---
schema_version: 2
artifact: spec
id: 001-example
format: markdown
language: pt-BR
---

# Exemplo

## Objetivo
Descreva a entrega e seus limites.

## Requisitos

- **REQ01** — Descreva um comportamento observável.

## Critérios de aceitação

- **AC01** — Descreva entradas e resultados esperados, incluindo falhas relevantes.
  - Cobre: REQ01
  - Método: automated
  - Checks: <configured check name>
~~~

Use method manual/inspection for observations; external criteria also declare Ambiente: external.
Checks must be names configured in agents/config.yaml (context header configured_checks), never the placeholder.
Do not invent commands or claim semantic coverage from exit codes.
Keep code examples and long rationale outside the structured list sections. Do not duplicate requirements there.

TASK.md uses the same small metadata with artifact: tasks and a list in Tarefas (or Tasks):

~~~markdown
## Tarefas

- [ ] **T01** — Implementar o comportamento e seus testes de regressão.
  - Cobre: REQ01, AC01
  - Depende de: —
  - Verificação: O cenário de aceitação e as regressões pertinentes passam.
~~~

Task markers follow RULES.md rule 5. Ordinary pending tasks carry no Situação/Status note; never generate legacy [/] or [>].
Cancelled tasks keep Cancelado por / Motivo do cancelamento. Deferred tasks use Tipo: verification,
Adiado por / Motivo do adiamento and cover external acceptance only.
A task is a cohesive verifiable outcome and may change several files. Light mode may omit TASK.md.
Notas/Notes holds only a current blocker or next action. Omit empty fields and redundant sections.
New standard/rigorous specs include RESEARCH.md: record actual findings and sources or explain why research
is not needed (not permitted in rigorous). Never invent research merely to fill a template.

Plan tests with implementation; permit TDD and incremental verification.
Use concrete initial-state/action/outcome examples in acceptance, including relevant failure/boundary cases.
Follow config quality.tdd; use quality.md when defining strategy or project-specific gates.
Classify external checks/criteria accurately before approval and separate external-only verification tasks from implementation.
Missing environment access calls for a safe user handoff, not mandatory production testing or an impossible completion gate.
Requirements, acceptance, tasks and tests may relate many-to-many.

## Context and authorization

In change.yaml select capabilities, decisions, skills and dependency spec IDs.
Prefer current capability contracts for reusable behavior; depends_on is only for real execution prerequisites.
Use optional related for historical spec IDs and historical: true on source/context objects only for nonessential provenance.
Missing unfinished dependencies only warn during planning, but must be resolved before execution.
Use project-relative paths or {path: ..., section: Exact heading}. Keep links to original requirements.
For task-only references, add tasks: [T01] to the path mapping (name for skills). Keep shared constraints common.
For meaningful changes, add a short impact/regression note in SPEC's body: affected consumers/shared contracts,
behavior to preserve, regression checks and any migration/cache/integration considerations.
A small isolated change may need one sentence. Do not create a separate impact document.

Before checking and approving the plan, replace template instructions and examples with actual requirements,
acceptance and tasks. Omit copied legends and empty optional sections; keep required metadata/structured sections
and real unresolved questions. Never invent content to fill a heading or copy these instructions into the spec.
Planning creates the task list; implementation updates it. Do not cosmetically rewrite approved scope without reviewing its approval.
Run sdd check ID and fix structural gaps. Explain the outcome, assumptions and material choices.
When the user has authorized this scope, record it with sdd approve ID --by NAME; do not ask again for the same scope.

When an approved business rule or policy changes, update the contract and affected task definitions while
preserving IDs. Run sdd revise ID --by NAME --reason REASON --dry-run to inspect impact, then record the revision.
Affected completed tasks and their dependents are reopened; policy/prose changes may conservatively reopen all.
Review and authorize the revised scope before continuing. Use a new linked spec for a separate deliverable.

When the plan is ready, end your report with the outcome and ask, in the user's language: start a new session
(recommended for fresh context) for Implement, or continue here? Include a pending scope
approval in the same message.
