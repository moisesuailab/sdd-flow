'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const io = require('../lib/io');
const md = require('../lib/markdown');
const project = require('../lib/project');
const { install, doctor, migrate, migrateSkills } = require('../lib/install');
const { harness, exportBundle } = require('../lib/adapters');
const { fixture, editConfig } = require('../test-support/project');

test('init preserves existing user instructions/config and repeated installation is idempotent', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-preserve-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  io.write(root, 'AGENTS.md', '# Team instructions\nKeep the integration invariant.\n');
  install(root);
  assert.equal(project.config(root).autonomy, 'step');
  const first = io.read(root, 'AGENTS.md');
  assert.match(first, /Keep the integration invariant/);
  install(root);
  assert.equal(io.read(root, 'AGENTS.md'), first);
  assert.equal((first.match(/sdd-flow:start/g) || []).length, 1);
  io.write(root, 'agents/PROJECT.md', '# Custom project map');
  editConfig(root, cfg => { cfg.autonomy = 'batch'; });
  install(root);
  assert.equal(project.config(root).autonomy, 'batch');
  install(root, { update: true });
  assert.equal(io.read(root, 'agents/PROJECT.md'), '# Custom project map');
  assert.equal(project.config(root).autonomy, 'batch');
});

test('updates preflight conflicts and only replace customized core with explicit backup', t => {
  const { root } = fixture(t);
  const original = io.read(root, 'agents/RULES.md');
  io.write(root, 'agents/RULES.md', original + '\nCUSTOM RULE\n');
  const plan = install(root, { update: true, dryRun: true });
  assert.ok(plan.conflicts.includes('agents/RULES.md'));
  assert.throws(() => install(root, { update: true }), /preserved/);
  assert.match(io.read(root, 'agents/RULES.md'), /CUSTOM RULE/);
  const result = install(root, { update: true, replaceManaged: true });
  assert.match(io.read(root, result.backup + '/agents/RULES.md'), /CUSTOM RULE/);
  assert.equal(io.read(root, 'agents/RULES.md'), original);
});

test('completed setup can be removed without doctor failure or updater resurrection', t => {
  const { root } = fixture(t);
  fs.unlinkSync(io.resolve(root, 'agents/SETUP.md'));
  assert.equal(doctor(root).valid, true);
  install(root, { update: true });
  assert.equal(io.exists(root, 'agents/SETUP.md'), false);
});

test('doctor reads each manifest once when diagnosing an updated project with legacy and archived specs', t => {
  const { root, spec } = fixture(t);
  const id = '002-archived';
  const archive = 'agents/archive/008-renamed';
  const contract = md.load(root, spec.relative + '/SPEC.md');
  io.write(root, archive + '/SPEC.md', md.markdown({ ...contract.data, id }, contract.body));
  project.writeChange(root, { id, relative: archive, change: { ...spec.change, id, mode: 'light', status: 'closed' } });
  io.write(root, 'agents/archive/003-legacy/SPEC.md', '# Legacy scope\n');
  spec.change.depends_on = [id];
  spec.change.sources = ['agents/specs/' + id + '/SPEC.md'];
  project.writeChange(root, spec);
  install(root, { update: true });

  const parseYaml = t.mock.method(md, 'parseYaml');
  const result = doctor(root);
  assert.equal(result.valid, true, result.errors.join('\n'));
  assert.deepEqual(result.details.specs, [
    { id: spec.id, status: 'draft', valid: true },
    { id, status: 'closed', valid: true },
  ]);
  assert.ok(result.warnings.includes('Legacy spec requires migration: 003-legacy'));
  assert.deepEqual(result.details.retention.issues, []);
  const manifests = parseYaml.mock.calls.map(call => call.arguments[1]).filter(file => file?.endsWith('/change.yaml'));
  assert.deepEqual(manifests.sort(), [archive + '/change.yaml', spec.relative + '/change.yaml']);
});

test('doctor reports Git timeouts without imposing its deadline on standalone privacy inspection', t => {
  const { root } = fixture(t);
  const childProcess = require('node:child_process');
  const git = t.mock.method(childProcess, 'spawnSync', (_command, _args, { timeout }) => {
    if (timeout) return { status: null, error: { code: 'ETIMEDOUT' } };
    return { status: 128 }; // Exercise the usual fallback when the project is outside Git.
  });
  const result = doctor(root);
  assert.equal(result.valid, false);
  assert.match(result.errors.join('\n'), /Git timed out during privacy inspection/);
  assert.ok(git.mock.calls[0].arguments[2].timeout > 0);
  assert.equal(require('../lib/privacy').scan(root).indexed, false);
  assert.equal(git.mock.calls[1].arguments[2].timeout, undefined);
});

test('numbering supports IDs beyond 999, archives and reserved deleted history', t => {
  const { root } = fixture(t);
  fs.mkdirSync(io.resolve(root, 'agents/archive/1000-old'), { recursive: true });
  const next = project.createSpec(root, 'next', 'light');
  assert.equal(next.id, '1001-next');
  fs.rmSync(io.resolve(root, next.relative), { recursive: true });
  assert.equal(project.createSpec(root, 'after-deletion', 'light').id, '1002-after-deletion');
});

test('native adapters activate commands/skills without overwriting unrelated settings or commands', t => {
  const { root } = fixture(t);
  io.write(root, '.claude/settings.json', '{"model":"existing","permissions":{"deny":["Read(secret)"]}}\n');
  io.write(root, '.claude/commands/sdd-personal.md', 'Keep my custom command.');
  io.write(root, 'CLAUDE.md', '# Existing Claude instructions\n');
  harness(root, 'claude-code');
  harness(root, 'opencode');
  assert.ok(io.exists(root, '.claude/skills/sdd-flow/SKILL.md'));
  assert.ok(io.exists(root, '.opencode/commands/sdd-close.md'));
  for (const prefix of ['.claude', '.opencode']) {
    const implementation = io.read(root, prefix + '/commands/sdd-implement.md');
    assert.match(implementation, /next_task and next_action from sdd status/);
    assert.match(implementation, /--phase implement with --task TASK_ID/);
    assert.match(implementation, /refresh it after compaction/);
  }
  assert.match(io.read(root, 'AGENTS.md'), /The packet already includes rules, policies, map and phase procedure/);
  assert.match(io.read(root, 'AGENTS.md'), /refresh it before continuing after compaction/);
  assert.match(io.read(root, 'AGENTS.md'), /the refreshed packet for current workflow rules/);
  assert.match(io.read(root, 'CLAUDE.md'), /Existing Claude/);
  assert.equal(JSON.parse(io.read(root, '.claude/settings.json')).model, 'existing');
  io.write(root, '.claude/commands/sdd-plan.md', 'Local customized wrapper.');
  const removed = harness(root, 'claude-code', { remove: true });
  assert.ok(removed.preserved.includes('.claude/commands/sdd-plan.md'));
  assert.equal(io.read(root, '.claude/commands/sdd-personal.md'), 'Keep my custom command.');
  assert.equal(io.read(root, '.claude/commands/sdd-plan.md'), 'Local customized wrapper.');
  assert.match(io.read(root, 'CLAUDE.md'), /Existing Claude/);
  assert.doesNotMatch(io.read(root, 'CLAUDE.md'), /sdd-flow:start/);
});

test('adapter conflicts prevent any partial writes', t => {
  const { root } = fixture(t);
  io.write(root, '.claude/commands/sdd-validate.md', 'Unowned command.');
  assert.throws(() => harness(root, 'claude-code'), /preserved/);
  assert.equal(io.exists(root, '.claude/commands/sdd-plan.md'), false);
});

test('exports use native layouts, licensing and references without a marketplace publication', t => {
  const { root } = fixture(t);
  for (const format of ['claude-code', 'opencode', 'agent-skills']) {
    const result = exportBundle(root, format, 'packages/' + format);
    assert.ok(io.exists(root, result.path + '/LICENSE'));
    assert.throws(() => exportBundle(root, format, result.path), /non-existing/);
  }
  const manifest = io.json(root, 'packages/claude-code/.claude-plugin/plugin.json');
  assert.equal(manifest.name, 'sdd-flow');
  assert.ok(io.exists(root, 'packages/claude-code/skills/sdd-flow/references/rules.md'));
  assert.ok(io.exists(root, 'packages/opencode/.opencode/skills/sdd-flow/SKILL.md'));
});

test('legacy migration preserves source bodies and never fabricates acceptance, approval or execution', t => {
  const { root } = fixture(t);
  io.write(root, 'agents/specs/002-legacy/SPEC.md', '# Legacy scope\n\nDo the original thing.');
  io.write(root, 'agents/specs/002-legacy/TASK.md', '# Tasks\n\n- [x] T01 — Original task\n');
  const plan = migrate(root, '002-legacy', { dryRun: true });
  assert.equal(plan.review_required, true);
  assert.equal(io.exists(root, 'agents/specs/002-legacy/change.yaml'), false);
  const result = migrate(root, '002-legacy');
  const migrated = project.loadSpec(root, '002-legacy');
  assert.equal(migrated.change.approval, null);
  assert.equal(migrated.change.status, 'draft');
  assert.match(io.read(root, result.backup + '/agents/specs/002-legacy/SPEC.md'), /original thing/);
  assert.match(io.read(root, 'agents/specs/002-legacy/SPEC.md'), /legacy: true/);
});

test('migrating a spec without SPEC.md fails clearly before writing anything', t => {
  const { root } = fixture(t);
  io.write(root, 'agents/specs/003-empty/TASK.md', '# Tasks\n');
  assert.throws(() => migrate(root, '003-empty', { dryRun: true }), /SPEC\.md is missing/);
  assert.throws(() => migrate(root, '003-empty'), /SPEC\.md is missing/);
  assert.equal(io.exists(root, 'agents/specs/003-empty/change.yaml'), false);
});

test('legacy skills are migrated with backup, preserved bodies and a derived description; invalid names are skipped', t => {
  const { root } = fixture(t);
  io.write(root, 'agents/skills/auth/SKILL.md', '# Skill: Auth\n\n## When to use this skill\nLoad when writing\r\nprotected functions.\n\n## Patterns\nBODY_MARKER\n');
  io.write(root, 'agents/skills/bare/SKILL.md', '# Bare skill\nNo guidance section.\n');
  io.write(root, 'agents/skills/Bad_Name/SKILL.md', '# Bad\n');
  io.write(root, 'agents/skills/modern/SKILL.md', md.markdown({ name: 'modern', description: 'Already valid.' }, '# Modern'));
  assert.throws(() => project.skills(root), /sdd skills migrate/);
  const plan = migrateSkills(root, { dryRun: true });
  assert.deepEqual(plan.skills.map(s => s.name).sort(), ['auth', 'bare']);
  assert.equal(plan.skipped.length, 1);
  assert.doesNotMatch(io.read(root, 'agents/skills/auth/SKILL.md'), /^---/);
  const result = migrateSkills(root);
  assert.match(io.read(root, result.backup + '/agents/skills/auth/SKILL.md'), /^# Skill: Auth/);
  assert.match(io.read(root, 'agents/skills/auth/SKILL.md'), /BODY_MARKER/);
  fs.rmSync(path.join(root, 'agents/skills/Bad_Name'), { recursive: true });
  const catalog = project.skills(root);
  assert.equal(catalog.find(s => s.name === 'auth').description, 'Load when writing protected functions.');
  assert.match(catalog.find(s => s.name === 'bare').description, /Legacy skill bare/);
  assert.equal(migrateSkills(root).skills.length, 0);
});

test('read-only dry runs do not acquire mutation locks or create an installation', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-preview-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const before = fs.readdirSync(root);
  const preview = install(root, { update: true, dryRun: true });
  assert.ok(preview.files.length);
  assert.deepEqual(fs.readdirSync(root), before);
});
