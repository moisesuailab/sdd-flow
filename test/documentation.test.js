'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const io = require('../lib/io');
const md = require('../lib/markdown');
const project = require('../lib/project');
const { context } = require('../lib/context');
const { fixture, editConfig, editMarkdown, cli } = require('../test-support/project');

test('shipped rules and intake require confirming a new spec before creating it, without treating creation as approval', () => {
  const rules = fs.readFileSync(require('node:path').join(__dirname, '..', 'templates/agents/RULES.md'), 'utf8');
  const intake = fs.readFileSync(require('node:path').join(__dirname, '..', 'templates/agents/prompts/intake.md'), 'utf8');
  assert.match(rules, /Confirm a new spec's name and scope[^.]*before creating it/);
  assert.match(rules, /creation never approves implementation scope/);
  assert.match(intake, /wait for confirmation unless creation is already authorized/);
  assert.match(intake, /treat creation as scope approval/);
});

test('shipped lifecycle guidance does not offer literal actor or reason placeholders', t => {
  const { root } = fixture(t);
  for (const file of ['QUICKSTART.md', 'agents/RULES.md', 'agents/prompts/rpi-plan.md', 'agents/prompts/rpi-close.md']) {
    assert.doesNotMatch(io.read(root, file), /--(?:by|reason) (?:NAME|USER|NOME|REASON|TEXT)\b/, file);
  }
});

test('phase transitions preserve confirmation, new-session resumption and fresh delegation', t => {
  const { root, spec } = fixture(t);
  const entry = io.read(root, 'AGENTS.md').replace(/\s+/g, ' ');
  assert.match(entry, /Before switching phases.*recommend a new session, ask where to continue, and wait for the answer, even if the next phase was already requested/);
  assert.match(entry, /Start directly in a new session opened for the requested phase/);
  assert.match(entry, /run `sdd context SPEC_ID --phase PHASE` before working/);
  assert.match(entry, /In `step`, verify and record one task, then stop for review unless the user authorized more tasks/);
  assert.match(io.read(root, 'agents/AGENTS.md'), /confirm the\s+user's choice as described in agents\/RULES\.md/);
  for (const phase of project.PHASES) {
    const packet = context(root, spec.id, { phase });
    assert.ok(!packet.entries.some(item => item.path === 'AGENTS.md'));
    const rules = packet.entries.find(entry => entry.path === 'agents/RULES.md');
    assert.ok(rules, `Missing workflow rules in the ${phase} packet`);
    const guidance = rules.content.replace(/\s+/g, ' ');
    assert.match(guidance, /Before switching phases in an ongoing conversation, ask where to run that next phase and wait for the answer/);
    assert.match(guidance, /Requests made before you ask, such as "continue here with Plan", do not count/);
    assert.match(guidance, /Start a new session \(recommended for fresh context\) or continue here\?/);
    assert.match(guidance, /If asking in chat, end the turn there/);
    assert.match(guidance, /tasks within a phase follow the autonomy rules/);
    assert.match(guidance, /A new session opened for a phase starts or resumes it without this question/);
    assert.match(guidance, /If they continue here, prefer delegating that phase/);
    assert.match(guidance, /delegate focused work, such as exploration, specific questions, reviews or test runs, to as many subagents as useful instead of doing everything here; otherwise work here/);
    assert.match(guidance, /delegation widens no authorization/);
    assert.match(guidance, /A new phase uses new child sessions: pass no earlier session ID \(`sessionID`\) or resume option/);
    assert.match(guidance, /Resume a child only for work in its own phase/);
    if (phase === 'research' || phase === 'plan') {
      const prompt = packet.entries.find(entry => entry.path === 'agents/prompts/rpi-' + phase + '.md');
      assert.match(prompt.content.replace(/\s+/g, ' '), /end your report with the outcome and ask, in the user's language: start a new session \(recommended for fresh context\) for \w+, or continue here\?/);
    }
    if (phase === 'implement') {
      const prompt = packet.entries.find(entry => entry.path === 'agents/prompts/rpi-implement.md').content.replace(/\s+/g, ' ');
      assert.match(prompt, /If no packet is available, read agents\/RULES\.md before editing/);
      assert.match(prompt, /In step, verify one task and stop for review unless the user explicitly authorized more/);
      assert.match(prompt, /Check a task with sdd verify ID --scope partial: criteria covered by an open task read not_run, and marking the task does not call for another run/);
      assert.match(prompt, /Plain sdd verify is the final check once every task is \[x\]; after it, change no task status or evidence \(Notes are free\)/);
      assert.match(prompt, /A Situação\/Status note is only em andamento or verificação externa pendente \(in progress or pending external verification\), with no other text; put blockers in Notes/);
    }
    if (phase === 'validate') {
      const prompt = packet.entries.find(entry => entry.path === 'agents/prompts/rpi-validate.md');
      assert.match(prompt.content.replace(/\s+/g, ' '), /If your review finds an unmet criterion, use only the partial scope: a final pass would record it as accepted/);
    }
  }
});

test('plan packets name the configured checks and the plan example cannot be copied as a real check', t => {
  const { root, spec } = fixture(t, { format: 'markdown' });
  const names = project.config(root).checks.map(check => check.name);
  assert.equal(context(root, spec.id, { phase: 'plan' }).configured_checks, names.join(', ') || 'none');
  assert.equal(context(root, spec.id, { phase: 'implement' }).configured_checks, undefined);
  const prompt = io.read(root, 'agents/prompts/rpi-plan.md');
  assert.match(prompt, /- Checks: <configured check name>/);
  assert.doesNotMatch(prompt, /- Checks: unit/);
});

test('setup guide asks for grounded, concrete skills without a minimum count or generic skills', () => {
  const setup = fs.readFileSync(require('node:path').join(__dirname, '..', 'templates/agents/SETUP.md'), 'utf8');
  assert.match(setup, /even if no code exists yet/);
  assert.match(setup, /Ground each skill in observed facts or documented decisions/);
  assert.match(setup, /do not require a minimum number of skills/);
  assert.match(setup, /Do not create generic skills/);
  assert.doesNotMatch(setup, /skills only for an actual need/);
});

test('documentation language is optional for existing configurations and validates locale tags', t => {
  const { root } = fixture(t);
  editConfig(root, cfg => { delete cfg.documentation; });
  assert.deepEqual(project.documentationSettings(project.config(root)), { language: 'auto', encoding: 'UTF-8' });
  for (const language of ['pt_br', '', 42]) {
    editConfig(root, cfg => { cfg.documentation = { language }; });
    assert.throws(() => project.config(root), /documentation.language/);
    // Restore directly because editConfig intentionally validates its starting configuration.
    const YAML = require('yaml');
    const cfg = md.parseYaml(io.read(root, project.CONFIG));
    delete cfg.documentation;
    io.write(root, project.CONFIG, YAML.stringify(cfg));
  }
  editConfig(root, cfg => { cfg.documentation = { language: 'pt-br' }; });
  assert.equal(project.documentationSettings(project.config(root)).language, 'pt-BR');
});

test('Portuguese project artifacts and selected context preserve accents while machine identifiers stay stable', t => {
  const { root, spec } = fixture(t);
  editConfig(root, cfg => { cfg.documentation = { language: 'pt-BR' }; });
  const created = project.createSpec(root, 'Ação de exportação', 'standard');
  assert.equal(created.id, '002-acao-de-exportacao');
  const generated = md.load(root, created.relative + '/SPEC.md');
  assert.match(generated.body, /Ação de exportação/);
  assert.match(generated.body, /## Objetivo/);
  assert.match(md.load(root, created.relative + '/TASK.md').body, /Plano de execução/);
  editMarkdown(root, spec.relative + '/SPEC.md', (data, document) => {
    data.requirements[0].description = 'Validar autorização, execução e revisão sem omissões.';
    document.body = '# Adição\n\n## Escopo\n\nPreservar informação e rastreabilidade.';
  });
  const packet = context(root, spec.id, { task: 'T01' });
  assert.deepEqual(packet.documentation, { language: 'pt-BR', encoding: 'UTF-8' });
  assert.match(packet.content, /autorização, execução e revisão sem omissões/);
  assert.match(packet.content, /Preservar informação/);
  assert.equal(packet.bytes, Buffer.byteLength(packet.content, 'utf8'));
});

test('reinitialization preserves language and configured mode without requesting a removed setup guide', t => {
  const { root } = fixture(t);
  editConfig(root, cfg => { cfg.documentation = { language: 'pt-BR' }; });
  const original = io.read(root, project.CONFIG);
  fs.unlinkSync(io.resolve(root, 'agents/SETUP.md'));
  const result = cli(root, ['init', '--mode', 'rigorous', '--json']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(io.read(root, project.CONFIG), original);
  assert.equal(io.exists(root, 'agents/SETUP.md'), false);
  assert.doesNotMatch(JSON.parse(result.stdout).next, /SETUP.md/);
  assert.match(JSON.parse(result.stdout).next, /no new setup/);
});

test('CLI reports invalid documentation configuration before creating a change', t => {
  const { root } = fixture(t);
  editConfig(root, cfg => { cfg.documentation = { language: 'pt_BR' }; });
  const result = cli(root, ['new', 'invalid-language', '--json']);
  assert.equal(result.status, 1);
  assert.match(JSON.parse(result.stdout).error, /documentation.language/);
  assert.equal(io.exists(root, 'agents/specs/002-invalid-language'), false);
});
