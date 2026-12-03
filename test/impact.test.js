'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const io = require('../lib/io');
const md = require('../lib/markdown');
const project = require('../lib/project');
const { fixture, editMarkdown, editConfig, cli } = require('../test-support/project');

function run(root, args, status = 0) {
  const result = cli(root, [...args, '--json']);
  assert.equal(result.status, status, result.error?.message || result.stdout || result.stderr);
  return JSON.parse(result.stdout);
}

function change(root, name, context, dependsOn = []) {
  const spec = project.createSpec(root, name, 'light');
  Object.assign(spec.change, { context, depends_on: dependsOn });
  project.writeChange(root, spec);
  return spec;
}

test('impact finds whole-file and overlapping Markdown sections with task-to-check links', t => {
  const { root, spec } = fixture(t, { format: 'markdown' });
  const file = 'docs/contrato.md';
  io.write(root, file, '# Contrato\r\n\r\n## Consulta\r\n\r\n~~~text\r\n### Falso\r\n~~~\r\n' +
    '### Paginação\r\n\r\nCONTRACT_BODY_FIXTURE\r\n\r\n### Limites\r\n\r\n50.\r\n\r\n## Exportação\r\n\r\nCSV.\r\n');
  spec.change.sources = [{ path: file, section: 'Consulta', tasks: ['T01'] }];
  project.writeChange(root, spec);
  editMarkdown(root, spec.relative + '/TASK.md', data => { data.tasks[0].covers = ['REQ01']; });
  const all = change(root, 'listagem', ['./' + file]);
  const paging = change(root, 'paginacao', [{ path: file, section: 'Paginação' }]);
  const limits = change(root, 'limites', [{ path: file, section: 'Limites' }]);
  const other = change(root, 'csv', [{ path: file, section: 'Exportação' }]);

  const args = ['impact', file, '--section', 'Paginação'];
  const result = run(root, args);
  assert.deepEqual(result.consumers.map(item => item.spec), [spec.id, all.id, paging.id]);
  assert.deepEqual(result.consumers[0], { spec: spec.id,
    links: [{ field: 'sources', section: 'Consulta', tasks: ['T01'] }],
    coverage: [{ task: 'T01', status: 'done', acceptance: [{ id: 'AC01', method: 'automated', checks: ['unit'] }] }],
  });
  assert.deepEqual(result.consumers[1].links, [{ field: 'context', section: null, tasks: null }]);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(run(root, ['impact', file, '--section', 'Consulta']).consumers.map(item => item.spec),
    [spec.id, all.id, paging.id, limits.id]);
  assert.deepEqual(run(root, ['impact', file]).consumers.map(item => item.spec), [spec.id, all.id, paging.id, limits.id, other.id]);
  assert.equal(run(root, ['impact', file, '--section', 'Falso'], 1).code, 'HEADING_NOT_FOUND');
  const text = cli(root, args);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /Spec 001-addition: sources # Consulta; tasks: T01/);
  assert.match(text.stdout, /Task T01 -> acceptance: AC01 \(checks: unit\)/);
  assert.doesNotMatch(text.stdout + JSON.stringify(result), /CONTRACT_BODY_FIXTURE|Adding 2 and 3|node --test/);
});

test('impact resolves renamed spec paths and reports dependency chains without writing or looping', t => {
  const { root, spec } = fixture(t);
  const owner = change(root, 'contract', []);
  const file = owner.relative + '/contract.md';
  io.write(root, file, '# Contract\n');
  spec.change.context = [file];
  const dependent = change(root, 'export', [], [spec.id]);
  const descendant = change(root, 'reports', [], [dependent.id]);
  // Even a cycle in a draft cannot make the read-only query loop.
  spec.change.depends_on = [descendant.id];
  project.writeChange(root, spec);
  const closed = change(root, 'closed', [file], [spec.id]);
  closed.change.status = 'closed';
  project.writeChange(root, closed);
  run(root, ['rename', owner.id, '--name', 'new-contract', '--by', 'Reviewer', '--reason', 'A clearer folder name.']);
  const currentFile = 'agents/specs/new-contract/contract.md';
  const lock = 'agents/.sdd/lock';
  io.writeJson(root, lock, { pid: process.pid });
  const snapshot = () => io.walk(root).map(file => [file, io.hash(fs.readFileSync(io.resolve(root, file)))]);
  const before = snapshot();
  const result = run(root, ['impact', currentFile, '--dependents']);
  assert.deepEqual(result.target, { path: currentFile, section: null });
  assert.deepEqual(result.consumers.map(item => item.spec), [spec.id]);
  assert.deepEqual(result.dependents, [
    { spec: dependent.id, chain: [spec.id, dependent.id] },
    { spec: descendant.id, chain: [spec.id, dependent.id, descendant.id] },
  ]);
  assert.deepEqual(run(root, ['impact', file, '--dependents']), result);
  assert.deepEqual(run(root, ['impact', './' + file, '--dependents']), result);
  assert.equal(Object.hasOwn(run(root, ['impact', file]), 'dependents'), false);
  assert.deepEqual(snapshot(), before);
});

test('impact diagnoses missing links, skips confidential material, and rejects unsafe paths', t => {
  const { root, spec } = fixture(t);
  const file = 'docs/public.md';
  io.write(root, file, '# Public\n\n## Rule\n\nUse the current rule.');
  spec.change.context = [file, { path: file, section: 'Removed heading' }];
  project.writeChange(root, spec);
  const broken = change(root, 'broken', [file]);
  io.write(root, broken.relative + '/change.yaml', 'invalid: [\n');
  const privateSpec = change(root, 'internal-notes', [file]);
  const secretPath = 'docs/internal/note.md';
  io.write(root, secretPath, '# Internal\n');
  editConfig(root, cfg => { cfg.privacy.sensitive_paths = [secretPath, privateSpec.relative]; });

  const section = run(root, ['impact', file, '--section', 'Rule']);
  assert.deepEqual(section.consumers.map(item => item.spec), [spec.id]);
  assert.equal(section.consumers[0].links.length, 1);
  assert.match(section.warnings.join('\n'), /declared heading.*not be found/);
  assert.match(section.warnings.join('\n'), /manifest could not be read/);
  assert.match(run(root, ['impact', secretPath], 1).error, /non-confidential/);
  assert.match(run(root, ['impact', '../outside.md'], 1).error, /outside the allowed project scope/);
  fs.symlinkSync(io.resolve(root, 'docs'), io.resolve(root, 'linked-docs'), 'junction');
  assert.match(run(root, ['impact', 'linked-docs/public.md'], 1).error, /Symbolic links are not followed/);

  fs.unlinkSync(io.resolve(root, file));
  const removed = run(root, ['impact', file]);
  assert.equal(removed.consumers[0].links.length, 2);
  assert.match(removed.warnings.join('\n'), /File is missing: docs\/public\.md/);
  const typo = run(root, ['impact', 'docs/publc.md']);
  assert.deepEqual(typo.consumers, []);
  assert.match(typo.warnings.join('\n'), /File is missing: docs\/publc\.md/);
  assert.match(run(root, ['impact', file, '--section', 'Rule'], 1).error, /without --section/);
});

test('impact explains that a named skill does not count as an explicit file link', t => {
  const { root, spec } = fixture(t);
  const skill = 'agents/skills/team-style/SKILL.md';
  io.write(root, skill, md.markdown({ name: 'team-style', description: 'Follow team style.' }, '# Guide'));
  spec.change.skills = ['team-style'];
  project.writeChange(root, spec);
  assert.deepEqual(run(root, ['impact', skill]).consumers, []);
  const text = cli(root, ['impact', skill]);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /links by skill name are excluded/);

  spec.change.context = [skill];
  project.writeChange(root, spec);
  assert.deepEqual(run(root, ['impact', skill]).consumers.map(item => item.spec), [spec.id]);
});

test('impact accepts Windows relative paths and compares case variants against the actual filesystem', t => {
  const { root, spec } = fixture(t);
  const file = 'docs/Contract Notes.md';
  const variant = 'docs/contract notes.md';
  io.write(root, file, '# Contract\n\n## Rule\n\nReviewed rule.');
  spec.change.context = [file];
  project.writeChange(root, spec);
  const args = ['--section', 'Rule'];
  const expected = run(root, ['impact', file, ...args]);
  const windowsInput = '.\\' + file.replaceAll('/', '\\');

  if (process.platform === 'win32') {
    assert.deepEqual(run(root, ['impact', windowsInput, ...args]), expected);
    assert.match(run(root, ['impact', '.\\docs\\..\\arithmetic.js'], 1).error, /outside the allowed project scope/);
    assert.match(run(root, ['impact', io.resolve(root, file)], 1).error, /Expected a relative project path/);
    assert.match(run(root, ['impact', '\\\\example.invalid\\share\\file.md'], 1).error, /Expected a relative project path/);
    if (io.exists(root, variant)) {
      assert.deepEqual(run(root, ['impact', variant, ...args]), expected);
      spec.change.context = [variant];
      project.writeChange(root, spec);
      assert.deepEqual(run(root, ['impact', file, ...args]), expected);
      editConfig(root, cfg => { cfg.privacy.sensitive_paths = [variant]; });
      assert.match(run(root, ['impact', windowsInput, ...args], 1).error, /non-confidential/);
      return;
    }
  } else {
    assert.match(run(root, ['impact', windowsInput], 1).error, /Expected a relative project path/);
    if (io.exists(root, variant)) return;
  }

  // On a case-sensitive volume the two spellings can denote different files.
  io.write(root, variant, '# Contract\n\n## Rule\n\nSeparate rule.');
  const other = change(root, 'case-sensitive-contract', [variant]);
  assert.deepEqual(run(root, ['impact', file, ...args]), expected);
  assert.deepEqual(run(root, ['impact', variant, ...args]).consumers.map(item => item.spec), [other.id]);
});
