'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const io = require('../lib/io');
const md = require('../lib/markdown');
const project = require('../lib/project');
const { approve, check } = require('../lib/check');
const { context } = require('../lib/context');
const { fixture, editMarkdown, editConfig, cli } = require('../test-support/project');

test('task context selects relevant acceptance and skills without loading history or every skill body', t => {
  const { root, spec } = fixture(t);
  editMarkdown(root, spec.relative + '/SPEC.md', data => {
    data.requirements.push({ id: 'REQ02', description: 'Unrelated behavior.' });
    data.acceptance.push({ id: 'AC02', description: 'Unrelated acceptance.', covers: ['REQ02'], method: 'manual' });
  });
  io.write(root, 'agents/skills/arithmetic/SKILL.md', md.markdown({ name: 'arithmetic', description: 'Implement numeric operations.' }, '# Arithmetic\nSELECTED_BODY'));
  io.write(root, 'agents/skills/unrelated/SKILL.md', md.markdown({ name: 'unrelated', description: 'Use for a separate domain.' }, '# Other\nUNRELATED_BODY'));
  io.write(root, spec.relative + '/PROGRESS.md', 'HISTORY_SHOULD_NOT_LOAD');
  spec.change.skills = ['arithmetic'];
  project.writeChange(root, spec);
  const packet = context(root, spec.id, { task: 'T01' });
  assert.match(packet.content, /SELECTED_BODY/);
  assert.doesNotMatch(packet.content, /UNRELATED_BODY|HISTORY_SHOULD_NOT_LOAD|Unrelated acceptance/);
  assert.deepEqual(packet.skills.map(skill => skill.name), ['arithmetic']);
  assert.equal(packet.skills_catalog.available, 2);
  assert.equal(packet.skills_catalog.discover, 'sdd skills list');
  assert.doesNotMatch(packet.content, /Use for a separate domain/);
  assert.ok(packet.entries.every(entry => entry.reason));
});

test('unused skill metadata does not inflate a task packet and duplicate whole-spec references do not defeat task selection', t => {
  const { root, spec } = fixture(t, { format: 'markdown' });
  editMarkdown(root, spec.relative + '/SPEC.md', data => {
    data.requirements.push({ id: 'REQ02', description: 'UNRELATED_REQUIREMENT_731' });
    data.acceptance.push({ id: 'AC02', description: 'Other scenario.', covers: ['REQ02'], method: 'manual' });
  });
  const before = context(root, spec.id, { task: 'T01' });
  for (let i = 0; i < 60; i++) io.write(root, 'agents/skills/domain-' + i + '/SKILL.md', md.markdown({
    name: 'domain-' + i, description: 'UNSELECTED_DOMAIN_DESCRIPTION_731 ' + 'Domain conventions. '.repeat(20),
  }, '# Procedure\n\nUnselected body.'));
  spec.change.context = [spec.relative + '/SPEC.md', './' + spec.relative + '/SPEC.md', spec.relative + '/TASK.md'];
  project.writeChange(root, spec);
  const after = context(root, spec.id, { task: 'T01' });
  assert.equal(after.skills_catalog.available, 60);
  assert.ok(after.bytes < before.bytes + 256);
  assert.doesNotMatch(after.content, /UNRELATED_REQUIREMENT_731|UNSELECTED_DOMAIN_DESCRIPTION_731/);
  assert.equal(after.entries.filter(entry => entry.path.endsWith('/SPEC.md')).length, 1);
  assert.equal(after.entries.filter(entry => entry.path.endsWith('/TASK.md')).length, 1);
});

test('heading references ignore fake headings in fenced code and do not cut by line count', t => {
  const { root, spec } = fixture(t);
  io.write(root, 'domain.md', '# Domain\n\n## Relevant\nStart\n~~~js\n## Fake\n~~~\n' + 'Detail\n'.repeat(30) + '## Other\nUNRELATED_SECTION\n');
  spec.change.context = [{ path: 'domain.md', section: 'Relevant' }];
  project.writeChange(root, spec);
  const packet = context(root, spec.id);
  assert.match(packet.content, /## Fake/);
  assert.match(packet.content, /Detail\nDetail/);
  assert.doesNotMatch(packet.content, /UNRELATED_SECTION/);
  assert.throws(() => md.section('# A', 'Missing', 'file'), /heading not found/);
});

test('overflow fails without silently dropping contracts or truncating a document', t => {
  const { root, spec } = fixture(t);
  io.write(root, 'domain.md', 'x'.repeat(12000));
  spec.change.context = ['domain.md'];
  project.writeChange(root, spec);
  assert.throws(() => context(root, spec.id, { maxBytes: 1024, budgetMode: 'strict' }), /Nothing was silently truncated/);
  assert.match(context(root, spec.id, { maxBytes: 60000, budgetMode: 'strict' }).content, /x{12000}/);
});

test('warn mode (default) keeps the full oversized packet with a warning; strict comes from config or option', t => {
  const { root, spec } = fixture(t);
  io.write(root, 'domain.md', 'x'.repeat(12000));
  spec.change.context = ['domain.md'];
  project.writeChange(root, spec);
  const packet = context(root, spec.id, { maxBytes: 1024 });
  assert.match(packet.content, /x{12000}/);
  assert.equal(packet.fits_budget, false);
  assert.equal(packet.budget_mode, 'warn');
  assert.ok(packet.warnings.some(text => text.includes('advisory budget')));
  assert.match(packet.content, /advisory budget/);
  editConfig(root, cfg => { cfg.context.budget_mode = 'strict'; });
  assert.throws(() => context(root, spec.id, { maxBytes: 1024 }), error => error.code === 'CONTEXT_BUDGET_EXCEEDED');
  assert.equal(context(root, spec.id, { maxBytes: 1024, budgetMode: 'warn' }).fits_budget, false);
  assert.equal(context(root, spec.id, { maxBytes: 1024, inspect: true }).fits_budget, false);
  assert.throws(() => context(root, spec.id, { budgetMode: 'loose' }), /Budget mode/);
  editConfig(root, cfg => { cfg.context.budget_mode = 'loose'; });
  assert.throws(() => project.config(root), /budget_mode/);
});

test('an oversized packet tells the agent to continue and leaves the budget to the user', t => {
  const { root, spec } = fixture(t);
  io.write(root, 'domain.md', 'x'.repeat(12000));
  spec.change.context = ['domain.md'];
  project.writeChange(root, spec);
  const warning = context(root, spec.id, { maxBytes: 1024 }).warnings.find(text => text.includes('advisory budget'));
  assert.match(warning, /continue with it.*the budget is the user's setting/);
  assert.match(warning, /Prefer --task/);
  const inspected = context(root, spec.id, { maxBytes: 1024, inspect: true });
  assert.match(inspected.note, /Advisory.*continue with it.*the user's setting/);
  assert.ok(inspected.suggestions.some(text => /user's decision: ask before/.test(text)));
  assert.equal(context(root, spec.id, { maxBytes: 60000, inspect: true }).note, undefined);
  assert.throws(() => context(root, spec.id, { maxBytes: 1024, budgetMode: 'strict' }), /user's decision, so ask first/);
});

test('referenced files above 2 MiB load whole or by section; internal reads keep the limit', t => {
  const { root, spec } = fixture(t);
  io.write(root, 'big.md', '# Big\n\n## Wanted\nWANTED_TEXT\n\n## Rest\n' + 'y'.repeat(3 * 1024 * 1024));
  spec.change.context = [{ path: 'big.md', section: 'Wanted' }];
  project.writeChange(root, spec);
  const packet = context(root, spec.id, { maxBytes: 1024 });
  assert.match(packet.content, /WANTED_TEXT/);
  assert.doesNotMatch(packet.content, /y{100}/);
  assert.ok(project.inputDigest(root, project.loadSpec(root, spec.id)).digest);
  spec.change.context = ['big.md'];
  project.writeChange(root, spec);
  assert.match(context(root, spec.id, { maxBytes: 1024 }).content, /y{1000}/);
  assert.throws(() => io.read(root, 'big.md'), /exceeds 2 MiB/);
});

test('inactive decisions and malformed skill catalogs are reported', t => {
  const { root, spec } = fixture(t);
  io.write(root, 'agents/decisions/old.md', md.markdown({ kind: 'decision', status: 'superseded' }, '# Old decision'));
  spec.change.decisions = ['agents/decisions/old.md'];
  project.writeChange(root, spec);
  assert.throws(() => context(root, spec.id), /not active/);
  io.write(root, 'agents/skills/example/SKILL.md', md.markdown({ name: 'wrong-name', description: 'Example.' }, '# Body'));
  assert.throws(() => project.skills(root), /name must match/);
});

test('context inspection and overflow diagnostics expose sizes and remedies without source bodies', t => {
  const { root, spec } = fixture(t);
  io.write(root, 'large.md', 'PRIVATE_REFERENCE_BODY'.repeat(500));
  spec.change.context = ['large.md'];
  project.writeChange(root, spec);
  const summary = context(root, spec.id, { maxBytes: 1024, inspect: true });
  assert.equal(summary.fits_budget, false);
  assert.ok(summary.documents.some(doc => doc.path === 'large.md' && doc.bytes > 1000));
  assert.ok(summary.suggestions.some(text => text.includes('linked specs')));
  assert.doesNotMatch(JSON.stringify(summary), /PRIVATE_REFERENCE_BODY/);
  assert.throws(() => context(root, spec.id, { maxBytes: 1024, budgetMode: 'strict' }), error =>
    error.code === 'CONTEXT_BUDGET_EXCEEDED' && error.diagnostics.fits_budget === false);
});

test('large original requirement sources can be referenced by an exact section', t => {
  const { root, spec } = fixture(t);
  io.write(root, 'prd.md', '# Product\n\n## Addition\nAdd two numbers.\n\n## Other modules\n' + 'UNRELATED_FEATURE'.repeat(3000));
  spec.change.sources = [{ path: 'prd.md', section: 'Addition' }];
  project.writeChange(root, spec);
  const packet = context(root, spec.id, { phase: 'plan' });
  assert.match(packet.content, /Add two numbers/);
  assert.doesNotMatch(packet.content, /UNRELATED_FEATURE/);
  assert.ok(project.inputDigest(root, project.loadSpec(root, spec.id)).digest);
});

test('task references keep shared constraints and leave other tasks’ documents out of the packet', t => {
  const { root, spec } = fixture(t, { format: 'markdown' });
  editMarkdown(root, spec.relative + '/TASK.md', data => {
    data.tasks.push({ ...data.tasks[0], id: 'T02', title: 'Handle the secondary behavior.' });
  });
  io.write(root, 'agents/POLICIES.md', 'MANDATORY_CONSTRAINT');
  io.write(root, 'shared.md', '# Shared\n\nCOMMON_REFERENCE');
  io.write(root, 'requirements.md', '# Product\n\n## First rule\n\nORIGINAL_REQUIREMENT');
  const capability = 'agents/current/arithmetic.md';
  const decision = 'agents/decisions/rounding.md';
  io.write(root, capability, md.markdown({ kind: 'capability', status: 'active' }, '# Behavior\n\nFIRST_TASK_CONTRACT'));
  io.write(root, decision, md.markdown({ kind: 'decision', status: 'active' }, '# Choice\n\nSECOND_TASK_ADR'));
  io.write(root, 'agents/skills/secondary/SKILL.md', md.markdown({ name: 'secondary', description: 'Secondary workflow' },
    '# Procedure\n\nSECOND_TASK_SKILL\n\n' + 'A worked example line.\n'.repeat(2500)));
  spec.change.capabilities = [{ path: capability, tasks: ['T01'] }];
  spec.change.decisions = [{ path: decision, tasks: ['T02'] }];
  spec.change.context = ['shared.md'];
  spec.change.sources = [{ path: 'requirements.md', section: 'First rule', tasks: ['T01'] }];
  spec.change.skills = [{ name: 'secondary', tasks: ['T02'] }];
  project.writeChange(root, spec);
  assert.equal(check(root, spec.id).valid, true);

  const first = context(root, spec.id, { task: 'T01', budgetMode: 'strict' });
  assert.equal(first.fits_budget, true);
  assert.match(first.content, /MANDATORY_CONSTRAINT/);
  assert.match(first.content, /COMMON_REFERENCE/);
  assert.match(first.content, /FIRST_TASK_CONTRACT/);
  assert.doesNotMatch(first.content, /SECOND_TASK|Secondary workflow|ORIGINAL_REQUIREMENT/);
  assert.match(context(root, spec.id, { phase: 'plan', task: 'T01' }).content, /ORIGINAL_REQUIREMENT/);
  const second = context(root, spec.id, { task: 'T02' });
  assert.equal(second.fits_budget, false);
  assert.doesNotMatch(second.warnings.join(' '), /Prefer --task/);
  assert.match(second.content, /SECOND_TASK_SKILL/);
  assert.doesNotMatch(second.content, /FIRST_TASK_CONTRACT/);
  const inspection = context(root, spec.id, { task: 'T01', inspect: true });
  assert.ok(inspection.omitted.some(entry => entry.target === decision && entry.reason === 'other tasks'));
  assert.ok(inspection.omitted.some(entry => entry.section === 'First rule' && entry.reason.includes('on demand')));
  assert.doesNotMatch(JSON.stringify(inspection), /FIRST_TASK_CONTRACT|SECOND_TASK_SKILL/);
  assert.match(context(root, spec.id).content, /SECOND_TASK_ADR/);

  spec.change.skills[0].tasks = ['T99'];
  project.writeChange(root, spec);
  assert.match(check(root, spec.id).errors.join('\n'), /unknown task T99/);
});

test('approved reference drift is detected per task and can be reviewed without reopening work', t => {
  const { root, spec } = fixture(t, { format: 'markdown' });
  editMarkdown(root, spec.relative + '/TASK.md', data => {
    data.tasks.push({ ...data.tasks[0], id: 'T02', title: 'Check the secondary behavior.' });
  });
  const decision = 'agents/decisions/rounding.md';
  const rule = value => md.markdown({ kind: 'decision', status: 'active' }, '# Rounding\n\n' + value);
  io.write(root, decision, rule('Round down.'));
  io.write(root, 'examples.md', '# Examples\n\n## Applicable\n\nExample one.\n\n## Other\n\nExample two.');
  spec.change.decisions = [{ path: decision, tasks: ['T01'] }];
  spec.change.context = [{ path: 'examples.md', section: 'Applicable' }, spec.relative + '/TASK.md'];
  project.writeChange(root, spec);
  const approval = approve(root, spec.id, 'Reviewer');
  const inspect = task => context(root, spec.id, { task, inspect: true });
  assert.equal(inspect('T01').freshness.status, 'current');

  editMarkdown(root, spec.relative + '/TASK.md', data => { data.tasks[0].evidence = 'Observed the check.'; });
  io.write(root, 'examples.md', '# Examples\n\n## Applicable\n\nExample one.\n\n## Other\n\nUnrelated section edit.');
  assert.equal(inspect('T01').freshness.status, 'current');

  io.write(root, decision, rule('Round up.'));
  assert.equal(inspect('T01').approval, 'current');
  assert.deepEqual(inspect('T01').freshness.changes.map(change => [change.target, change.status]), [[decision, 'changed']]);
  assert.equal(inspect('T02').freshness.status, 'current');
  assert.match(check(root, spec.id, { phase: 'implement' }).warnings.join('\n'), /Context references changed/);
  assert.match(context(root, spec.id, { task: 'T01' }).content, /--task T01 --inspect/);

  const acknowledge = () => cli(root, ['context', spec.id, '--acknowledge', '--by', 'Reviewer', '--reason', 'Reviewed against the same scope.', '--json']);
  const review = acknowledge();
  assert.equal(review.status, 0, review.stdout || review.stderr);
  assert.equal(JSON.parse(review.stdout).updated, true);
  assert.equal(JSON.parse(acknowledge().stdout).updated, false);
  const stored = project.loadSpec(root, spec.id).change.approval;
  assert.equal(stored.digest, approval.digest);
  assert.equal(stored.at, approval.at);
  assert.equal(io.json(root, spec.relative + '/' + stored.context_review).type, 'context-review');
  assert.equal(inspect('T01').freshness.baseline, 'review');
  assert.equal(inspect('T01').freshness.status, 'current');
  assert.equal(md.load(root, spec.relative + '/TASK.md').data.tasks[0].status, 'done');

  io.write(root, 'examples.md', '# Examples\n\n## Renamed heading\n\nExample one.');
  assert.ok(inspect('T01').omitted.some(entry => entry.section === 'Applicable' && /heading not found/.test(entry.reason)));
  assert.equal(inspect('T01').freshness.changes[0].status, 'unavailable');
  assert.throws(() => context(root, spec.id, { task: 'T01' }), /heading not found/);
});

test('older approval records remain valid and inspection stays read-only', t => {
  const { root, spec } = fixture(t, { format: 'markdown' });
  const approval = approve(root, spec.id, 'Reviewer');
  const file = spec.relative + '/' + approval.snapshot;
  const snapshot = io.json(root, file);
  delete snapshot.context_instructions;
  io.writeJson(root, file, snapshot);
  const previous = context(root, spec.id, { inspect: true });
  assert.equal(previous.approval, 'current');
  assert.equal(previous.freshness.instruction_status, 'unrecorded');
  delete snapshot.context_sources;
  io.writeJson(root, file, snapshot);
  const history = spec.relative + '/.sdd/history';
  const before = io.walk(root, history);
  const result = cli(root, ['context', spec.id, '--inspect', '--json']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).freshness.status, 'unrecorded');
  assert.equal(check(root, spec.id, { phase: 'implement' }).valid, true);
  assert.equal(cli(root, ['context', spec.id, '--inspect', '--record']).status, 1);
  assert.deepEqual(io.walk(root, history), before);

  editMarkdown(root, spec.relative + '/SPEC.md', data => { data.requirements[0].description = 'Add finite numbers only.'; });
  const review = cli(root, ['context', spec.id, '--acknowledge', '--by', 'Reviewer', '--reason', 'Review old records.', '--json']);
  assert.equal(review.status, 1);
  assert.match(review.stdout, /current scope approval/);
  assert.deepEqual(io.walk(root, history), before);
});

test('instruction drift is scoped to the phase and the packet reloads current guidance', t => {
  const { root, spec } = fixture(t, { format: 'markdown' });
  const approval = approve(root, spec.id, 'Reviewer');
  const rules = 'agents/RULES.md';
  const plan = 'agents/prompts/rpi-plan.md';
  const implement = 'agents/prompts/rpi-implement.md';
  const append = (file, text) => io.write(root, file, io.read(root, file) + '\n' + text + '\n');
  const inspect = phase => context(root, spec.id, { phase, task: 'T01', inspect: true });

  append(plan, 'PLANNING_ONLY_INSTRUCTION');
  assert.equal(inspect('implement').freshness.instruction_status, 'current');
  assert.equal(inspect('plan').freshness.changes[0].target, plan);
  append(rules, 'CURRENT_RULE_INSTRUCTION');
  append(implement, 'CURRENT_PHASE_INSTRUCTION');
  const preview = inspect('implement');
  assert.equal(preview.freshness.instruction_status, 'changed');
  assert.deepEqual(preview.freshness.changes.map(item => [item.field, item.target]), [['instructions', rules], ['instructions', implement]]);
  assert.equal(preview.approval, 'current');
  assert.match(check(root, spec.id, { phase: 'implement' }).warnings.join('\n'), /Context references changed \(2\)/);
  const freshPacket = context(root, spec.id, { task: 'T01' });
  assert.match(freshPacket.content, /CURRENT_RULE_INSTRUCTION/);
  assert.match(freshPacket.content, /CURRENT_PHASE_INSTRUCTION/);
  assert.doesNotMatch(freshPacket.content, /PLANNING_ONLY_INSTRUCTION|instruction_status/);

  const reviewed = cli(root, ['context', spec.id, '--acknowledge', '--by', 'Reviewer', '--reason', 'Reviewed workflow guidance.', '--json']);
  assert.equal(reviewed.status, 0, reviewed.stdout);
  assert.equal(inspect('implement').freshness.instruction_status, 'current');
  assert.equal(project.loadSpec(root, spec.id).change.approval.digest, approval.digest);
});

test('task context reuses catalog and privacy configuration reads while detecting fresh changes', t => {
  const { root, spec } = fixture(t, { format: 'markdown' });
  const base = project.createSpec(root, 'shared-base', 'light');
  const publicDoc = base.relative + '/detail.md';
  const privateDoc = 'docs/internal/note.md';
  io.write(root, publicDoc, '# Details\n\n## Applicable\n\nUseful details.');
  io.write(root, privateDoc, 'PRIVATE_BODY_FIXTURE');
  editConfig(root, cfg => { cfg.privacy.sensitive_paths = ['docs/internal']; });
  spec.change.context = [{ path: publicDoc, section: 'Applicable' }, privateDoc];
  spec.change.depends_on = [base.id];
  project.writeChange(root, spec);
  approve(root, spec.id, 'Reviewer');

  const read = t.mock.method(io, 'read');
  const packet = context(root, spec.id, { task: 'T01' });
  const reads = file => read.mock.calls.filter(call => call.arguments[1] === file).length;
  assert.equal(reads(spec.relative + '/change.yaml'), 1);
  assert.equal(reads(base.relative + '/change.yaml'), 1);
  assert.equal(reads(project.CONFIG), 2); // Packet selection and an independent scope check.
  assert.match(packet.content, /Useful details/);
  assert.doesNotMatch(packet.content, /PRIVATE_BODY_FIXTURE/);

  io.write(root, publicDoc, '# Details\n\n## Applicable\n\nNew details.');
  const inspection = context(root, spec.id, { task: 'T01', inspect: true });
  assert.equal(inspection.approval, 'current');
  assert.deepEqual(inspection.freshness.changes.map(change => change.target), [publicDoc]);
  const local = context(root, spec.id, { task: 'T01', includePrivate: true });
  assert.match(local.content, /New details/);
  assert.match(local.content, /PRIVATE_BODY_FIXTURE/);
});
