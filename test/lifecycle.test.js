'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const io = require('../lib/io');
const project = require('../lib/project');
const { context } = require('../lib/context');
const { approve, check } = require('../lib/check');
const lifecycle = require('../lib/verification');
const progress = require('../lib/progress');
const history = require('../lib/history');
const { fixture, editMarkdown, editConfig, cli } = require('../test-support/project');

test('automated verification executes actual regression tests and closes with archival', async t => {
  const { root, spec } = fixture(t);
  approve(root, spec.id, 'Reviewer');
  const receipt = await lifecycle.verify(root, spec.id);
  assert.equal(receipt.verdict, 'passed');
  assert.equal(receipt.acceptance_verified, true);
  assert.equal(receipt.checks[0].exit_code, 0);
  assert.match(io.read(root, spec.relative + '/' + receipt.checks[0].log), /AC01 addition/);
  const closed = lifecycle.close(root, spec.id, { by: 'Reviewer', note: 'Local behavior; no lasting contract changed.', archive: true });
  assert.equal(closed.status, 'closed');
  assert.match(closed.path, /agents\/archive/);
  assert.equal(lifecycle.currentReceipt(root, project.loadSpec(root, spec.id)).verdict, 'passed');
  const next = project.createSpec(root, 'next', 'light');
  assert.match(next.id, /^002-/);
});

test('a failing real test cannot produce a passing receipt or close the change', async t => {
  const { root, spec } = fixture(t);
  approve(root, spec.id, 'Reviewer');
  io.write(root, 'arithmetic.js', 'exports.add = (a, b) => a - b;\n');
  const receipt = await lifecycle.verify(root, spec.id);
  assert.equal(receipt.verdict, 'failed');
  assert.notEqual(receipt.checks[0].exit_code, 0);
  assert.throws(() => lifecycle.close(root, spec.id, { by: 'Reviewer', note: 'No lasting contract.' }), /full passed/);
});

test('source and acceptance changes invalidate prior verification rather than reusing it', async t => {
  const { root, spec } = fixture(t);
  approve(root, spec.id, 'Reviewer');
  await lifecycle.verify(root, spec.id);
  io.write(root, 'untracked-integration.js', 'exports.enabled = true;\n');
  assert.throws(() => lifecycle.currentReceipt(root, project.loadSpec(root, spec.id)), /stale/);
  await lifecycle.verify(root, spec.id);
  editMarkdown(root, spec.relative + '/SPEC.md', data => { data.acceptance[0].description = 'New expected behavior.'; });
  assert.throws(() => lifecycle.currentReceipt(root, project.loadSpec(root, spec.id)), /stale/);
});

test('a success record that no longer matches the inputs is marked in packets and status', async t => {
  const { root, spec } = fixture(t);
  approve(root, spec.id, 'Reviewer');
  await lifecycle.verify(root, spec.id);
  const saved = io.json(root, project.receiptFile(spec));
  assert.match(saved.note, /run sdd status /);
  assert.equal(io.json(root, spec.relative + '/' + project.internal(spec, 'runs/' + saved.run_id + '/receipt.json')).note, undefined);
  assert.match(io.read(root, spec.relative + '/VALIDATION.md'), /`sdd status /);
  const packet = phase => context(root, spec.id, { phase });
  const assertMarked = (phase, marked) => {
    const { recorded_verification: record, warnings } = packet(phase);
    assert.equal(record.verdict, 'passed', phase);
    assert.equal(record.current, marked ? false : undefined, phase);
    assert.equal(record.acceptance_verified, !marked, phase);
    assert.equal(warnings.some(item => item.startsWith('Recorded verification is outdated')), marked, phase);
  };
  const assertStatus = (next_action, verification) => {
    const current = project.loadSpec(root, spec.id);
    const result = progress.next(root, current, project.approvalValid(root, current));
    assert.equal(result.next_action, next_action);
    assert.equal(result.verification, verification);
  };
  assertMarked('validate', false);
  assertMarked('close', false);
  assertStatus('review-verification', undefined);

  io.write(root, 'arithmetic.js', io.read(root, 'arithmetic.js') + '// Edited after verification.\n');
  assertMarked('validate', true);
  assertMarked('close', true);
  assertMarked('implement', false);
  assertStatus('verify', 'outdated');

  await lifecycle.verify(root, spec.id);
  assertMarked('validate', false);
  editMarkdown(root, spec.relative + '/SPEC.md', data => { data.acceptance[0].description = 'New expected behavior.'; });
  assertMarked('validate', true);
  assertStatus('review-scope', 'outdated');

  approve(root, spec.id, 'Reviewer');
  await lifecycle.verify(root, spec.id);
  lifecycle.close(root, spec.id, { by: 'Reviewer', note: 'No lasting contract changed.' });
  io.write(root, 'arithmetic.js', io.read(root, 'arithmetic.js') + '// Later work.\n');
  assertMarked('close', false);
});

test('an unapproved scope says to ask before editing, in the implementation packet and targeted status', t => {
  const { root, spec } = fixture(t);
  const warned = phase => context(root, spec.id, { phase }).warnings.some(item => item.startsWith('Scope is not approved:'));
  const hint = () => {
    const current = project.loadSpec(root, spec.id);
    return progress.next(root, current, project.approvalValid(root, current)).record_approval;
  };
  assert.equal(warned('implement'), true);
  assert.equal(warned('plan'), false);
  assert.equal(warned('validate'), false);
  assert.match(hint(), /sdd approve .*Editing files does not approve/);
  approve(root, spec.id, 'Reviewer');
  assert.equal(warned('implement'), false);
  assert.equal(hint(), undefined);
  editConfig(root, config => { config.approval = 'optional'; });
  editMarkdown(root, spec.relative + '/SPEC.md', data => { data.requirements[0].description = 'Add only finite numbers.'; });
  assert.equal(warned('implement'), false);
  assert.equal(hint(), undefined);
});

test('the close packet of an open change says that running the phase does not authorize closing', async t => {
  const { root, spec } = fixture(t);
  const warned = phase => context(root, spec.id, { phase }).warnings.some(item => item.startsWith('Running this phase does not authorize closing'));
  approve(root, spec.id, 'Reviewer');
  await lifecycle.verify(root, spec.id);
  assert.equal(warned('close'), true);
  assert.equal(warned('validate'), false);
  assert.throws(() => lifecycle.close(root, spec.id), /has not authorized closing/);
  lifecycle.close(root, spec.id, { by: 'Reviewer', note: 'No lasting contract changed.' });
  assert.equal(warned('close'), false);
});

test('approval and closure need a person, not a role or tool label, and earlier records stay valid', t => {
  const { root, spec } = fixture(t);
  const manifest = () => io.read(root, spec.relative + '/change.yaml');
  const before = manifest();
  const generic = ['user', 'The User', 'User approved the scope in the conversation.', 'usuário', 'Revisor', 'agent', 'AI-Agent',
    'system', 'automated', 'me', 'gemma_local', 'Gemma-4', 'llama-3-70b-instruct'];
  for (const by of generic) {
    assert.throws(() => approve(root, spec.id, by), /does not name a person/, by);
    assert.throws(() => lifecycle.close(root, spec.id, { by }), /does not name a person/, by);
  }
  assert.equal(manifest(), before);
  for (const by of ['Reviewer', 'Responsável', 'Moisés', 'Gemma', 'Claude', 'Usha', 'Meg', 'Ai', 'MUTANTE']) {
    assert.doesNotThrow(() => history.requireNamedActor(by), by);
  }
  approve(root, spec.id, 'Reviewer');
  const recorded = project.loadSpec(root, spec.id);
  recorded.change.approval.by = 'user';
  project.writeChange(root, recorded);
  assert.equal(project.approvalValid(root, project.loadSpec(root, spec.id)), true);
});

test('verification skips Git submodule metadata but binds the checked-out source', async t => {
  const { root, spec } = fixture(t, { format: 'markdown' });
  const dependency = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-submodule-'));
  t.after(() => fs.rmSync(dependency, { recursive: true, force: true }));
  const git = (cwd, ...args) => {
    const result = spawnSync('git', [
      '-c', 'core.autocrlf=false', '-c', 'core.hooksPath=.git/no-hooks', '-c', 'commit.gpgsign=false',
      '-c', 'user.name=SDD Test', '-c', 'user.email=sdd-test@example.invalid', ...args,
    ], { cwd, encoding: 'utf8', timeout: 15000 });
    assert.equal(result.status, 0, result.error?.message || result.stderr);
  };
  const source = 'exports.add = (a, b) => a + b;\n';
  git(dependency, 'init', '-q', '--template=');
  io.write(dependency, 'arithmetic.js', source);
  git(dependency, 'add', 'arithmetic.js');
  git(dependency, 'commit', '-qm', 'Add arithmetic dependency');
  git(root, 'init', '-q', '--template=');
  git(root, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', dependency, 'vendor/lib');
  assert.ok(fs.statSync(path.join(root, 'vendor', 'lib', '.git')).isFile());
  io.write(root, 'arithmetic.js', "module.exports = require('./vendor/lib/arithmetic');\n");

  approve(root, spec.id, 'Reviewer');
  assert.equal((await lifecycle.verify(root, spec.id)).verdict, 'passed');
  const review = { by: 'Reviewer', note: 'No lasting contract changed.' };
  io.write(root, 'vendor/lib/arithmetic.js', source + '// Edited after verification.\n');
  assert.throws(() => lifecycle.close(root, spec.id, review), /Verification is stale/);
  assert.equal((await lifecycle.verify(root, spec.id)).verdict, 'passed');
  assert.equal(lifecycle.close(root, spec.id, review).status, 'closed');
});

test('partial verification is allowed with pending tasks, but cannot close', async t => {
  const { root, spec } = fixture(t);
  editMarkdown(root, spec.relative + '/TASK.md', data => { data.tasks[0].status = 'pending'; });
  approve(root, spec.id, 'Reviewer');
  assert.equal(check(root, spec.id, { final: true }).valid, false);
  const receipt = await lifecycle.verify(root, spec.id, { scope: 'partial' });
  assert.equal(receipt.verdict, 'partial');
  assert.equal(receipt.checks[0].result, 'passed');
  assert.equal(receipt.acceptance_verified, false);
  assert.equal(receipt.criteria[0].result, 'not_run');
  assert.deepEqual(receipt.criteria[0].pending_tasks, ['T01']);
  assert.throws(() => lifecycle.close(root, spec.id, { by: 'Reviewer', note: 'No lasting contract.' }), /unfinished/);
});

test('a shared check cannot pass open or unlinked acceptance during partial verification', async t => {
  const { root, spec } = fixture(t, { format: 'markdown' });
  editMarkdown(root, spec.relative + '/SPEC.md', ({ requirements, acceptance }) => {
    requirements.push({ id: 'REQ02', description: 'Format the preview.' });
    acceptance.push(
      { id: 'AC02', description: 'Preview is formatted.', covers: ['REQ02'], method: 'automated', checks: ['unit'] },
      { id: 'AC03', description: 'Separately review an addition boundary.', covers: ['REQ01'], method: 'automated', checks: ['unit'] },
      { id: 'AC04', description: 'Preview preserves the agreed wording.', covers: ['REQ02'], method: 'inspection' },
    );
  });
  editMarkdown(root, spec.relative + '/TASK.md', ({ tasks }) => {
    tasks[0].covers = ['AC01'];
    tasks.push({ ...tasks[0], id: 'T02', title: 'Format the preview.', status: 'in_progress', covers: ['REQ02'] });
  });
  approve(root, spec.id, 'Reviewer');
  const evidence = lifecycle.evidenceTemplate(root, spec.id);
  Object.assign(evidence.cases[0], { result: 'passed', by: 'Reviewer', at: new Date().toISOString(), notes: 'Inspected the wording.' });
  io.writeJson(root, evidence.path, evidence);
  const receipt = await lifecycle.verify(root, spec.id, { scope: 'partial', evidence: evidence.path });
  assert.equal(receipt.checks[0].result, 'passed');
  assert.equal(receipt.acceptance_verified, false);
  assert.deepEqual(receipt.criteria.map(({ id, result, pending_tasks }) => [id, result, pending_tasks]), [
    ['AC01', 'passed', undefined], ['AC02', 'not_run', ['T02']], ['AC03', 'not_run', []], ['AC04', 'passed', undefined],
  ]);
  const report = io.read(root, spec.relative + '/VALIDATION.md');
  assert.match(report, /Acceptance fully verified:\*\* no/);
  assert.match(report, /Waiting on tasks: AC02 \(T02\)\./);
  assert.match(report, /\| AC02 \| automated \| pending \(T02\) \|/);
  assert.match(report, /\| AC03 \| automated \| pending \(no linked task\) \|/);

  const receiptFile = project.receiptFile(spec);
  io.writeJson(root, receiptFile, { ...receipt, acceptance_verified: true });
  assert.equal(context(root, spec.id, { task: 'T02' }).recorded_verification.acceptance_verified, false);
  assert.equal(io.json(root, receiptFile).acceptance_verified, true);

  io.write(root, 'arithmetic.js', 'exports.add = (a, b) => a - b;\n');
  const failed = await lifecycle.verify(root, spec.id, { scope: 'partial' });
  assert.equal(failed.checks[0].result, 'failed');
  assert.equal(failed.verdict, 'failed');
  assert.equal(failed.acceptance_verified, false);
});

test('light changes can pass their checks in partial feedback without claiming final acceptance', async t => {
  const { root, spec } = fixture(t, { mode: 'light' });
  approve(root, spec.id, 'Reviewer');
  const partial = await lifecycle.verify(root, spec.id, { scope: 'partial' });
  assert.equal(partial.criteria[0].result, 'passed');
  assert.equal(partial.acceptance_verified, false);
  const full = await lifecycle.verify(root, spec.id);
  assert.equal(full.acceptance_verified, true);
});

test('manual and inspection evidence can genuinely pass and close without an automated framework', async t => {
  for (const method of ['manual', 'inspection']) {
    const { root, spec } = fixture(t, { mode: 'light', method });
    approve(root, spec.id, 'Reviewer');
    const partial = await lifecycle.verify(root, spec.id);
    assert.equal(partial.verdict, 'partial');
    const template = lifecycle.evidenceTemplate(root, spec.id);
    template.cases[0] = { ...template.cases[0], result: 'passed', by: 'Reviewer', at: new Date().toISOString(), notes: 'Observed 2 + 3 = 5.' };
    io.writeJson(root, template.path, template);
    const receipt = await lifecycle.verify(root, spec.id, { evidence: template.path });
    assert.equal(receipt.verdict, 'passed');
    assert.equal(receipt.criteria[0].method, method);
    assert.equal(lifecycle.close(root, spec.id, { by: 'Reviewer', note: 'No contract changes.' }).status, 'closed');
  }
});

test('manual evidence is rejected after source changes or when reviewer/result is fabricated structurally', async t => {
  const { root, spec } = fixture(t, { method: 'manual' });
  approve(root, spec.id, 'Reviewer');
  const template = lifecycle.evidenceTemplate(root, spec.id);
  template.cases[0].result = 'passed';
  io.writeJson(root, template.path, template);
  await assert.rejects(lifecycle.verify(root, spec.id, { evidence: template.path }), /by, at and notes/);
  io.write(root, 'arithmetic.js', 'exports.add = (a, b) => Number(a) + Number(b);\n');
  await assert.rejects(lifecycle.verify(root, spec.id, { evidence: template.path }), /stale/);
});

test('regenerating evidence preserves previous observations and returns a new usable path', t => {
  const { root, spec } = fixture(t, { method: 'manual' });
  const first = lifecycle.evidenceTemplate(root, spec.id);
  const bytes = io.read(root, first.path);
  const second = lifecycle.evidenceTemplate(root, spec.id);
  assert.notEqual(first.path, second.path);
  assert.equal(io.read(root, first.path), bytes);
  assert.ok(io.exists(root, second.path));
  assert.throws(() => lifecycle.evidenceTemplate(root, spec.id, first.path), /EEXIST/);
});

test('changed logs and evidence artifacts invalidate closure', async t => {
  const { root, spec } = fixture(t);
  approve(root, spec.id, 'Reviewer');
  const receipt = await lifecycle.verify(root, spec.id);
  io.write(root, spec.relative + '/' + receipt.checks[0].log, 'Replaced output');
  assert.throws(() => lifecycle.currentReceipt(root, project.loadSpec(root, spec.id)), /log changed/);
});

test('commands changing application source during verification fail the receipt', async t => {
  const { root, spec } = fixture(t);
  editConfig(root, cfg => { cfg.checks[0].command = 'node -e "require(\'fs\').writeFileSync(\'mutation.txt\',\'changed\')"'; });
  approve(root, spec.id, 'Reviewer');
  const receipt = await lifecycle.verify(root, spec.id);
  assert.equal(receipt.unchanged, false);
  assert.equal(receipt.verdict, 'failed');
});

test('check timeout records an actual failure instead of an unbounded verification loop', async t => {
  const run = await lifecycle.runCheck(process.cwd(), { name: 'slow', command: 'node -e "setTimeout(() => {}, 10000)"', timeout_ms: 80 });
  assert.equal(run.timed_out, true);
  assert.equal(run.result, 'failed');
});

test('task-scoped capability contracts must still record consolidation before closure', async t => {
  const { root, spec } = fixture(t);
  io.write(root, 'agents/current/arithmetic.md', require('../lib/markdown').markdown({
    schema_version: 2, kind: 'capability', id: 'arithmetic', description: 'Arithmetic behavior.', status: 'active', changes: [],
  }, '# Arithmetic\n\nAdd finite numbers.'));
  spec.change.capabilities = [{ path: 'agents/current/arithmetic.md', tasks: ['T01'] }];
  project.writeChange(root, spec);
  approve(root, spec.id, 'Reviewer');
  await lifecycle.verify(root, spec.id);
  assert.throws(() => lifecycle.close(root, spec.id, { by: 'Reviewer' }), /consolidate/);
  editMarkdown(root, 'agents/current/arithmetic.md', data => { data.changes = [spec.id]; });
  assert.throws(() => lifecycle.currentReceipt(root, project.loadSpec(root, spec.id)), /stale/);
  await lifecycle.verify(root, spec.id);
  assert.equal(lifecycle.close(root, spec.id, { by: 'Reviewer' }).status, 'closed');
});

test('reopening an archived change preserves history and requires a new verification', async t => {
  const { root, spec } = fixture(t);
  approve(root, spec.id, 'Reviewer');
  await lifecycle.verify(root, spec.id);
  lifecycle.close(root, spec.id, { by: 'Reviewer', note: 'No contract change.', archive: true });
  const result = cli(root, ['reopen', spec.id, '--by', 'Reviewer', '--reason', 'Extend the approved implementation.', '--json']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(project.loadSpec(root, spec.id).change.status, 'implementing');
  assert.throws(() => lifecycle.currentReceipt(root, project.loadSpec(root, spec.id)), /No verification/);
});

test('verification links local context receipts and distinguishes actual checks from declared diff review', async t => {
  const { root, spec } = fixture(t, { format: 'markdown' });
  io.write(root, 'domain.md', '# Domain\n\nCONTEXT_BODY_NOT_STORED');
  spec.change.context = ['domain.md'];
  project.writeChange(root, spec);
  approve(root, spec.id, 'Reviewer');
  const prepared = cli(root, ['context', spec.id, '--task', 'T01', '--record', '--json']);
  assert.equal(prepared.status, 0, prepared.stdout || prepared.stderr);
  const packet = JSON.parse(prepared.stdout);
  const file = spec.relative + '/.sdd/history/context-' + packet.context_id + '.json';
  const body = io.read(root, file);
  const record = JSON.parse(body);
  assert.equal(record.task, 'T01');
  assert.equal(record.context_digest, io.hash(packet.content));
  assert.ok(record.documents.some(entry => entry.path === 'domain.md' && entry.digest));
  assert.match(packet.content, /CONTEXT_BODY_NOT_STORED/);
  assert.doesNotMatch(body, /CONTEXT_BODY_NOT_STORED/);
  assert.ok(!packet.content.includes(packet.context_id));

  const checked = cli(root, ['verify', spec.id, '--context-id', packet.context_id,
    '--reviewed-path', './arithmetic.js', '--by', 'Reviewer', '--json']);
  assert.equal(checked.status, 0, checked.stdout || checked.stderr);
  const receipt = JSON.parse(checked.stdout);
  assert.equal(receipt.verdict, 'passed');
  assert.deepEqual(receipt.context_audit.contexts, [{ context_id: packet.context_id, phase: 'implement',
    task: 'T01', record_digest: io.hash(body), scope_matches: true, declared_sources_match: true, instructions_match: true }]);
  assert.deepEqual(receipt.context_audit.diff_review, { by: 'Reviewer', paths: ['arithmetic.js'] });
  assert.match(io.read(root, spec.relative + '/VALIDATION.md'), /Linked context packets: 1/);

  io.write(root, 'domain.md', '# Domain\n\nA revised reference.');
  io.write(root, 'agents/RULES.md', io.read(root, 'agents/RULES.md') + '\nOne revised workflow rule.\n');
  const later = await lifecycle.verify(root, spec.id, { contextIds: [packet.context_id] });
  assert.equal(later.context_audit.contexts[0].scope_matches, true);
  assert.equal(later.context_audit.contexts[0].declared_sources_match, false);
  assert.equal(later.context_audit.contexts[0].instructions_match, false);
  assert.equal(later.context_audit.diff_review, undefined);
  await assert.rejects(lifecycle.verify(root, spec.id, { contextIds: ['00000000-0000-0000-0000-000000000000'] }), /not found for this change/);
  assert.equal(lifecycle.currentReceipt(root, project.loadSpec(root, spec.id)).run_id, later.run_id);
});
