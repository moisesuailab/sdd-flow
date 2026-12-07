'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const io = require('../lib/io');
const md = require('../lib/markdown');
const project = require('../lib/project');
const { block, install, doctor, migrate, migrateSkills } = require('../lib/install');
const { harness, exportBundle } = require('../lib/adapters');
const { fixture, editConfig, cli } = require('../test-support/project');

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

test('init and update refuse a config.yaml from another tool before writing anything', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-foreign-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const foreign = 'model: gpt\ntemperature: 0.2\n';
  io.write(root, 'agents/config.yaml', foreign);
  io.write(root, 'agents/planner.py', 'def plan():\n    return 1\n');
  for (const attempt of [() => install(root), () => install(root, { update: true }), () => install(root, { update: true, dryRun: true })]) {
    assert.throws(attempt, /not an sdd-flow schema 2 config/);
  }
  for (const args of [['init'], ['update'], ['update', '--dry-run']]) {
    const result = cli(root, [...args, '--json']);
    assert.equal(result.status, 1, result.stderr);
    assert.match(JSON.parse(result.stdout).error, /not an sdd-flow schema 2 config/);
  }
  assert.equal(io.read(root, 'agents/config.yaml'), foreign);
  assert.deepEqual(fs.readdirSync(io.resolve(root, 'agents')).sort(), ['config.yaml', 'planner.py']);
  assert.equal(io.exists(root, 'AGENTS.md'), false);
  for (const unreadable of ['', '- model\n', 'schema_version: [\n', 'schema_version: "2"\n']) {
    io.write(root, 'agents/config.yaml', unreadable);
    assert.throws(() => install(root), /not an sdd-flow schema 2 config/);
  }
});

test('the foreign config check leaves projects with a schema 2 config or an inventory alone', t => {
  const { root } = fixture(t);
  fs.unlinkSync(io.resolve(root, 'agents/.sdd/installed.json'));
  assert.doesNotThrow(() => install(root));
  assert.ok(io.exists(root, 'agents/.sdd/installed.json'));
  io.write(root, 'agents/config.yaml', 'schema_version: 3\n');
  assert.doesNotThrow(() => install(root, { update: true }));
  assert.equal(io.read(root, 'agents/config.yaml'), 'schema_version: 3\n');
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-bare-'));
  t.after(() => fs.rmSync(bare, { recursive: true, force: true }));
  io.write(bare, 'agents/planner.py', 'def plan():\n    return 1\n');
  assert.doesNotThrow(() => install(bare));
  assert.equal(io.read(bare, 'agents/planner.py'), 'def plan():\n    return 1\n');
  assert.equal(project.config(bare).schema_version, 2);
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

test('updates preserve a customized AGENTS block when its inventory entry is missing', t => {
  const { root } = fixture(t);
  const inventoryPath = 'agents/.sdd/installed.json';
  const inventory = io.json(root, inventoryPath);
  const prefix = '# Team instructions\r\n\r\nReview the local integration.  \r\n\r\n';
  const suffix = '\r\n# More team instructions\r\n';
  const stockBlock = block(io.read(root, 'AGENTS.md')).content.replace(/\r?\n/g, '\r\n');
  const stock = prefix + stockBlock + suffix;
  const sdd = (args, status) => {
    const result = cli(root, [...args, '--json']);
    assert.equal(result.status, status, result.error?.message || result.stdout || result.stderr);
    return JSON.parse(result.stdout);
  };

  fs.unlinkSync(io.resolve(root, inventoryPath));
  io.write(root, 'AGENTS.md', stock);
  const unchanged = sdd(['update', '--dry-run'], 0);
  assert.equal(unchanged.files.find(file => file.path === 'AGENTS.md').action, 'unchanged');

  const edited = stock.replace('<!-- sdd-flow:end -->', 'Keep the invoice invariant before changing shared code.\r\n<!-- sdd-flow:end -->');
  io.write(root, 'AGENTS.md', edited);
  const missingTemplate = 'agents/prompts/rpi-validate.md';
  fs.unlinkSync(io.resolve(root, missingTemplate));
  assert.deepEqual(sdd(['update', '--dry-run'], 1).conflicts, ['AGENTS.md']);
  assert.match(sdd(['update'], 1).error, /AGENTS\.md/);
  assert.equal(io.read(root, 'AGENTS.md'), edited);
  assert.equal(io.exists(root, inventoryPath), false);
  assert.equal(io.exists(root, missingTemplate), false);

  delete inventory.files['AGENTS.md'];
  io.writeJson(root, inventoryPath, inventory);
  assert.deepEqual(sdd(['update', '--dry-run'], 1).conflicts, ['AGENTS.md']);
  const replaced = sdd(['update', '--replace-managed'], 0);
  assert.equal(io.read(root, replaced.backup + '/AGENTS.md'), edited);
  assert.equal(io.read(root, 'AGENTS.md'), stock);
});

test('CLI upgrades older byte-hash inventories and keeps scope approval in clean LF and CRLF clones', t => {
  const { root, spec } = fixture(t, { format: 'markdown' });
  const checkouts = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-upgrade-'));
  t.after(() => fs.rmSync(checkouts, { recursive: true, force: true }));
  const inventoryPath = 'agents/.sdd/installed.json';
  const adaptersPath = 'agents/.sdd/adapters.json';
  const command = '.opencode/commands/sdd-implement.md';
  const localInstructions = '# Team instructions\n\nKeep the integration invariant.  \n\n';
  const oldEntry = '<!-- sdd-flow:start -->\nOld workflow entry point.\n<!-- sdd-flow:end -->\n';
  io.write(root, '.gitattributes', '* text=auto\n');
  io.write(root, 'AGENTS.md', localInstructions + oldEntry);
  io.write(root, 'agents/RULES.md', '# Previous stock rules\r\n\r\nRead the plan first.\r\n');
  const inventory = io.json(root, inventoryPath);
  inventory.files['AGENTS.md'].hash = io.hash(block(oldEntry).content);
  inventory.files['agents/RULES.md'].hash = io.hash(io.read(root, 'agents/RULES.md'));
  io.writeJson(root, inventoryPath, inventory);
  harness(root, 'opencode');
  io.write(root, command, '# Previous stock implement command\r\n');
  const adapters = io.json(root, adaptersPath);
  for (const [file, record] of Object.entries(adapters.opencode)) record.hash = io.hash(io.read(root, file));
  io.writeJson(root, adaptersPath, adapters);
  // Prior approvals hashed the policy text as read, even when its two files used different endings.
  const policy = io.read(root, 'agents/POLICIES.md').replace(/\r?\n/g, '\r\n');
  io.write(root, 'agents/POLICIES.md', policy);
  io.write(root, 'agents/QUALITY.md', io.normalizeLineEndings(io.read(root, 'agents/QUALITY.md')));
  const approval = { by: 'Reviewer', at: new Date().toISOString(), digest: io.digest(project.scopeDocument(root, spec)) };
  spec.change.approval = approval;
  spec.change.status = 'implementing';
  project.writeChange(root, spec);

  const git = (cwd, args) => {
    const result = spawnSync('git', ['-c', 'core.safecrlf=false', ...args], { cwd, encoding: 'utf8', timeout: 20000 });
    assert.equal(result.status, 0, result.error?.message || result.stderr);
    return result.stdout;
  };
  const sdd = (cwd, args, code = 0) => {
    const result = cli(cwd, [...args, '--json']);
    assert.equal(result.status, code, result.error?.message || result.stdout || result.stderr);
    return JSON.parse(result.stdout);
  };
  git(root, ['init', '-q', '--template=']);
  git(root, ['-c', 'core.autocrlf=false', 'add', '.']);
  git(root, ['-c', 'user.name=SDD Test', '-c', 'user.email=sdd-test@example.invalid', '-c', 'commit.gpgsign=false',
    '-c', 'core.hooksPath=.git/no-hooks', 'commit', '-qm', 'Previous installation']);

  for (const [label, eol] of [['lf', '\n'], ['crlf', '\r\n']]) {
    const clone = path.join(checkouts, label);
    git(checkouts, ['clone', '-q', '--local', '--no-hardlinks', '-c', 'core.eol=lf', '-c', 'core.autocrlf=' + (label === 'crlf'), root, clone]);
    assert.equal(io.read(clone, 'agents/RULES.md').match(/\r?\n/)[0], eol);
    const health = sdd(clone, ['doctor']);
    assert.doesNotMatch(health.warnings.join('\n'), /local edits/i);
    assert.deepEqual(health.warnings.filter(warning => /rerun sdd harness/i.test(warning)),
      ['opencode: 1 adapter file differs from this CLI version; rerun sdd harness opencode']);
    const preview = sdd(clone, ['update', '--dry-run']);
    assert.deepEqual(preview.conflicts, []);
    assert.equal(preview.files.find(file => file.path === 'agents/RULES.md').action, 'update');
    sdd(clone, ['harness', 'opencode', '--dry-run']);
    assert.equal(git(clone, ['status', '--porcelain']), '');

    sdd(clone, ['update']);
    sdd(clone, ['harness', 'opencode']);
    assert.ok(io.read(clone, 'AGENTS.md').startsWith(localInstructions.replace(/\n/g, eol)));
    assert.equal(io.read(clone, command).match(/\r?\n/)[0], eol);
    assert.equal(io.read(clone, 'agents/RULES.md').match(/\r?\n/)[0], eol);
    assert.equal(sdd(clone, ['check', spec.id, '--phase', 'implement']).valid, true);
    assert.equal(project.loadSpec(clone, spec.id).change.approval.digest, approval.digest);
    assert.doesNotMatch(sdd(clone, ['doctor']).warnings.join('\n'), /local edits|rerun sdd harness/i);

    io.write(clone, 'agents/RULES.md', io.read(clone, 'agents/RULES.md') + eol + 'Actual project edit.' + eol);
    assert.deepEqual(sdd(clone, ['update', '--dry-run'], 1).conflicts, ['agents/RULES.md']);
    io.write(clone, 'agents/POLICIES.md', io.read(clone, 'agents/POLICIES.md') + eol + 'Actual policy edit.' + eol);
    assert.equal(sdd(clone, ['status', spec.id])[0].approval, 'missing-or-stale');
  }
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
    for (const phase of project.PHASES) {
      const command = io.read(root, prefix + '/commands/sdd-' + phase + '.md');
      assert.ok(command.includes(`Run only the ${phase} phase.`));
      assert.match(command, /wait for the user to answer, even if they requested the next phase directly or in advance/);
      assert.match(command, /If this command is the first user message, this is already the new session: do not ask where to run this phase/);
    }
    const implementation = io.read(root, prefix + '/commands/sdd-implement.md');
    assert.match(implementation, /next_task and next_action from sdd status/);
    assert.match(implementation, /--phase implement with --task TASK_ID/);
    assert.match(implementation, /refresh it after compaction/);
    const validation = io.read(root, prefix + '/commands/sdd-validate.md');
    assert.match(validation, /run sdd verify SPEC_ID for final validation or use --scope partial/);
    assert.match(validation, /without a current receipt, report formal validation as pending/);
  }
  assert.match(io.read(root, 'AGENTS.md'), /The packet already includes rules, policies, map and phase procedure/);
  assert.match(io.read(root, 'AGENTS.md'), /refresh it before continuing after compaction/);
  assert.match(io.read(root, 'AGENTS.md'), /the refreshed packet for current workflow rules/);
  assert.match(io.read(root, 'CLAUDE.md'), /Existing Claude/);
  assert.equal(JSON.parse(io.read(root, '.claude/settings.json')).model, 'existing');
  for (const file of ['CLAUDE.md', '.claude/commands/sdd-close.md']) {
    io.write(root, file, io.read(root, file).replace(/\r?\n/g, '\r\n'));
  }
  io.write(root, '.claude/commands/sdd-plan.md', 'Local customized wrapper.');
  const removed = harness(root, 'claude-code', { remove: true });
  assert.ok(removed.removed.includes('.claude/commands/sdd-close.md'));
  assert.ok(removed.preserved.includes('.claude/commands/sdd-plan.md'));
  assert.equal(io.read(root, '.claude/commands/sdd-personal.md'), 'Keep my custom command.');
  assert.equal(io.read(root, '.claude/commands/sdd-plan.md'), 'Local customized wrapper.');
  assert.equal(io.read(root, 'CLAUDE.md'), '# Existing Claude instructions\r\n');
});

test('doctor counts adapter files that differ from the CLI once per adapter and stops after a refresh', t => {
  const { root } = fixture(t);
  harness(root, 'claude-code');
  harness(root, 'opencode');
  const inventory = io.json(root, 'agents/.sdd/adapters.json');
  for (const file of ['.claude/commands/sdd-plan.md', '.claude/skills/sdd-flow/SKILL.md']) {
    io.write(root, file, io.read(root, file).replace('\n---\n', '\nolder wording\n---\n'));
    inventory['claude-code'][file].hash = io.hash(io.normalizeLineEndings(io.read(root, file)));
  }
  io.writeJson(root, 'agents/.sdd/adapters.json', inventory);
  const differing = () => doctor(root).warnings.filter(warning => /from this CLI version/.test(warning));
  assert.deepEqual(differing(), ['claude-code: 2 adapter files differ from this CLI version; rerun sdd harness claude-code']);
  harness(root, 'claude-code');
  assert.deepEqual(differing(), []);
  assert.deepEqual(doctor(root).warnings.filter(warning => /rerun sdd harness|local edits/.test(warning)), []);
  const edited = '.claude/commands/sdd-close.md';
  io.write(root, edited, io.read(root, edited) + 'Team rule.\n');
  const report = doctor(root);
  assert.equal(report.valid, true);
  assert.deepEqual(report.warnings.filter(warning => /local edits|from this CLI version/.test(warning)),
    ['claude-code: adapter file has local edits: ' + edited]);
});

test('removing an adapter restores the original entry point in LF and CRLF checkouts', t => {
  for (const eol of ['\n', '\r\n']) {
    const { root } = fixture(t);
    const originals = [
      ['# Team notes', '', 'Our own rule.', ''].join(eol),
      ['', '    Literal example', '', '# Team notes', 'Rule with trailing spaces.  ', '', ''].join(eol),
      '# Team notes without a final newline',
      '',
    ];
    for (const original of originals) {
      io.write(root, 'CLAUDE.md', original);
      harness(root, 'claude-code');
      harness(root, 'claude-code');
      assert.notEqual(io.read(root, 'CLAUDE.md'), original);
      harness(root, 'claude-code', { remove: true });
      assert.equal(io.read(root, 'CLAUDE.md'), original);
    }
  }
});

test('removing a previously installed entry point preserves bytes around its managed block', t => {
  const { root } = fixture(t);
  const file = 'CLAUDE.md';
  harness(root, 'claude-code');
  harness(root, 'claude-code', { remove: true });
  assert.equal(io.exists(root, file), false);
  harness(root, 'claude-code');
  const installed = block(io.read(root, file)).content;
  const prefix = '\r\n    A literal example from the team.\r\n\r\n';
  const suffix = '\r\n\r\n# Team rules\r\nPreserve our indentation.  \r\n\r\n';
  const existing = prefix + installed + suffix;
  io.write(root, file, existing);
  const stateFile = 'agents/.sdd/adapters.json';
  const state = io.json(root, stateFile);
  state['claude-code'][file] = { hash: io.hash(installed), block: true };
  io.writeJson(root, stateFile, state);
  assert.ok(harness(root, 'claude-code', { remove: true, dryRun: true }).removed.includes(file));
  assert.equal(io.read(root, file), existing);
  harness(root, 'claude-code', { remove: true });
  assert.equal(io.read(root, file), prefix + suffix);
});

test('adapter refresh recognizes unchanged 1.3.3 commands but preflights custom commands', t => {
  const { root } = fixture(t);
  const oldCommand = 'Read and follow `agents/prompts/rpi-research.md`.\r\n\r\nSpec: $ARGUMENTS\r\n';
  const legacy = '.claude/commands/sdd-research.md';
  io.write(root, legacy, oldCommand);
  io.write(root, '.claude/commands/sdd-validate.md', 'Unowned command.');
  assert.throws(() => harness(root, 'claude-code'), /preserved/);
  assert.equal(io.read(root, legacy), oldCommand);
  assert.equal(io.exists(root, '.claude/commands/sdd-plan.md'), false);
  fs.unlinkSync(io.resolve(root, '.claude/commands/sdd-validate.md'));
  assert.ok(harness(root, 'claude-code', { dryRun: true }).files.includes(legacy));
  assert.equal(io.read(root, legacy), oldCommand);
  harness(root, 'claude-code');
  assert.match(io.read(root, legacy), /^---\r\ndescription: Run the SDD research/);
});

test('adapter preview reports creates, updates, and an inventory-only refresh without touching files', t => {
  const { root } = fixture(t);
  const inventory = 'agents/.sdd/adapters.json';
  const first = harness(root, 'claude-code', { dryRun: true });
  assert.equal(first.inventory_changed, true);
  assert.deepEqual(first.changes, first.files.map(path => ({ path, action: 'create' })));
  assert.ok(first.files.every(file => !io.exists(root, file)));
  assert.equal(io.exists(root, inventory), false);

  harness(root, 'claude-code');
  const rules = 'agents/RULES.md';
  const copiedRules = '.claude/skills/sdd-flow/references/rules.md';
  const missing = '.claude/commands/sdd-close.md';
  const originalRules = io.read(root, copiedRules);
  const existing = io.read(root, inventory);
  io.write(root, rules, originalRules + '\nUpdated project guidance.\n');
  fs.unlinkSync(io.resolve(root, missing));
  const preview = harness(root, 'claude-code', { dryRun: true });
  assert.deepEqual(preview.files, first.files);
  assert.deepEqual(preview.changes, [{ path: missing, action: 'create' }, { path: copiedRules, action: 'update' }]);
  assert.equal(preview.inventory_changed, true);
  assert.equal(io.exists(root, missing), false);
  assert.equal(io.read(root, copiedRules), originalRules);
  assert.equal(io.read(root, inventory), existing);

  harness(root, 'claude-code');
  const crlfInventory = io.read(root, inventory).replace(/\r?\n/g, '\r\n');
  io.write(root, inventory, crlfInventory);
  const current = harness(root, 'claude-code', { dryRun: true });
  assert.deepEqual(current.changes, []);
  assert.equal(current.inventory_changed, false);
  harness(root, 'claude-code');
  assert.equal(io.read(root, inventory), crlfInventory);
  fs.unlinkSync(io.resolve(root, inventory));
  const adopt = harness(root, 'claude-code', { dryRun: true });
  assert.deepEqual(adopt.changes, []);
  assert.equal(adopt.inventory_changed, true);
  assert.equal(io.exists(root, inventory), false);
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
