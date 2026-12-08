'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const YAML = require('yaml');
const io = require('../lib/io');
const md = require('../lib/markdown');
const { fixture, cli, CLI } = require('../test-support/project');

test('CLI exposes strict arguments, JSON diagnostics and nonzero check failure', t => {
  const { root, spec } = fixture(t);
  const valid = cli(root, ['check', spec.id, '--json']);
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(JSON.parse(valid.stdout).valid, true);
  const unapproved = cli(root, ['check', spec.id, '--phase', 'implement', '--json']);
  assert.equal(unapproved.status, 1);
  assert.equal(JSON.parse(unapproved.stdout).valid, false);
  for (const args of [['new', 'feature', '--unknown'], ['new', 'feature', '--scope', 'partial'], ['doctor', 'extra'], ['harness', 'invalid']]) {
    const result = cli(root, [...args, '--json']);
    assert.equal(result.status, 1);
    assert.ok(JSON.parse(result.stdout).error);
  }
});

test('copied attribution placeholders are rejected before recording approval, lifecycle changes or reviews', t => {
  const { root, spec } = fixture(t, { format: 'markdown' });
  const run = (command, ...args) => cli(root, [command, spec.id, ...args, '--json']);
  const approved = run('approve', '--by', 'Moisés');
  assert.equal(approved.status, 0, approved.stdout || approved.stderr);
  const packet = run('context', '--record');
  assert.equal(packet.status, 0, packet.stdout || packet.stderr);
  const { context_id } = JSON.parse(packet.stdout);
  const files = () => [...io.walk(root, spec.relative), 'agents/.sdd/registry.json'].map(file => [file, io.read(root, file)]);
  const before = files();

  const commands = [
    ['approve', '--by', 'NAME'],
    ['approve', '--by', 'USER'],
    ['close', '--by', '<NAME>'],
    ['cancel', '--reason', 'TEXT', '--by', 'Moisés'],
    ['reopen', '--by', '<nome>', '--reason', 'Resume the spec.'],
    ['archive', '--reason', '<reason>', '--by', 'Moisés'],
    ['restore', '--by', 'NOME', '--reason', 'Restore the spec.'],
    ['rename', '--reason', 'REASON', '--by', 'Moisés', '--name', 'renamed', '--dry-run'],
    ['remove', '--reason', 'MOTIVO', '--by', 'Moisés'],
    ['revise', '--reason', '<text>', '--by', 'Moisés'],
    ['context', '--by', 'USER', '--reason', 'Reviewed.', '--acknowledge'],
    ['verify', '--by', '<user>', '--context-id', context_id, '--reviewed-path', 'arithmetic.js'],
  ];
  for (const [command, flag, ...args] of commands) {
    const rejected = run(command, flag, ...args);
    assert.equal(rejected.status, 1, command + ': ' + (rejected.stdout || rejected.stderr));
    assert.ok(JSON.parse(rejected.stdout).error.includes('Replace the placeholder in ' + flag), command);
  }
  assert.deepEqual(files(), before);
});

test('an approval without --by records nothing and sends an unauthorized caller back to the user', t => {
  const { root, spec } = fixture(t, { format: 'markdown' });
  const before = io.read(root, spec.relative + '/change.yaml');
  const bare = cli(root, ['approve', spec.id, '--json']);
  assert.equal(bare.status, 1);
  assert.equal(JSON.parse(bare.stdout).error, 'Nothing recorded. If the user has not authorized this scope, ask them and wait. If they already did, repeat with --by.');
  assert.equal(io.read(root, spec.relative + '/change.yaml'), before);
});

test('doctor shows progress in interactive use and keeps its JSON report and redirected output stable', t => {
  const { root } = fixture(t);
  const script = `
    Object.defineProperty(process.stderr, 'isTTY', { value: true });
    require(process.argv[1]).main(process.argv.slice(2)).then(code => { process.exitCode = code; });
  `;
  const runOnTerminal = args => spawnSync(process.execPath, ['-e', script, CLI, 'doctor', ...args], {
    cwd: root, encoding: 'utf8', timeout: 20000,
  });
  const interactive = runOnTerminal([]);
  const json = runOnTerminal(['--json']);
  const captured = cli(root, ['doctor']);
  for (const result of [interactive, json, captured]) assert.equal(result.status, 0, result.error?.message || result.stderr);
  assert.match(interactive.stderr, /^SDD doctor: Checking project configuration/m);
  assert.match(interactive.stderr, /^SDD doctor: Scanning workflow artifacts/m);
  assert.match(interactive.stderr, /^SDD doctor: Validating active and archived specs/m);
  assert.equal(json.stderr, '');
  assert.equal(captured.stderr, '');
  assert.equal(interactive.stdout, json.stdout);
  assert.equal(captured.stdout, json.stdout);
  assert.equal(JSON.parse(json.stdout).valid, true);
});

test('CLI context budget: warn exits 0, strict exits 1, inspect exits 0, invalid mode rejected', t => {
  const { root, spec } = fixture(t);
  io.write(root, 'domain.md', 'x'.repeat(12000));
  spec.change.context = ['domain.md'];
  require('../lib/project').writeChange(root, spec);
  const base = ['context', spec.id, '--max-bytes', '1024', '--json'];
  const warned = cli(root, base);
  assert.equal(warned.status, 0, warned.stderr);
  assert.equal(JSON.parse(warned.stdout).fits_budget, false);
  const strict = cli(root, [...base, '--budget-mode', 'strict']);
  assert.equal(strict.status, 1);
  assert.match(strict.stdout, /CONTEXT_BUDGET_EXCEEDED|exceeds budget/);
  assert.equal(cli(root, [...base, '--budget-mode', 'strict', '--inspect']).status, 0);
  assert.equal(cli(root, [...base, '--budget-mode', 'loose']).status, 1);
});

test('JSON context emits each selected document body once with entry metadata instead of a second copy', t => {
  const { root, spec } = fixture(t, { format: 'markdown' });
  const document = md.load(root, spec.relative + '/SPEC.md');
  document.data.requirements[0].description += ' UNIQUE_REQUIREMENT_731';
  io.write(root, spec.relative + '/SPEC.md', md.markdown(document.data, document.body));
  const response = cli(root, ['context', spec.id, '--task', 'T01', '--json']);
  assert.equal(response.status, 0, response.stderr);
  const packet = JSON.parse(response.stdout);
  assert.equal((response.stdout.match(/UNIQUE_REQUIREMENT_731/g) || []).length, 1);
  assert.ok(packet.entries.every(entry => !Object.hasOwn(entry, 'content') && Number.isInteger(entry.bytes)));
  assert.match(packet.content, /UNIQUE_REQUIREMENT_731/);
});

test('mutations are serialized while readers remain available', t => {
  const { root, spec } = fixture(t);
  const file = 'agents/.sdd/lock';
  const started = '2026-01-01T00:00:00.000Z';
  io.writeJson(root, file, { pid: process.pid, started });
  const before = io.read(root, file);
  const mutation = cli(root, ['new', 'concurrent', '--json']);
  assert.equal(mutation.status, 1);
  assert.match(mutation.stdout, /Another SDD mutation/);
  assert.equal(cli(root, ['context', spec.id, '--task', 'T01', '--json']).status, 0);
  assert.equal(cli(root, ['status', spec.id, '--json']).status, 0);
  const full = JSON.parse(cli(root, ['doctor', '--json']).stdout);
  assert.equal(full.valid, true);
  assert.deepEqual(full.details.lock, { path: file, pid: process.pid, started });
  assert.match(full.warnings.join('\n'), /lock present.*recorded PID.*confirm no SDD process/);
  const result = cli(root, ['doctor', '--summary']);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { valid: true, errors: full.errors, warnings: full.warnings });
  assert.equal(io.read(root, file), before);

  io.write(root, file, '{"incomplete":"UNREADABLE_LOCK_FIXTURE');
  const incomplete = JSON.parse(cli(root, ['doctor', '--json']).stdout);
  assert.deepEqual(incomplete.details.lock, { path: file });
  assert.doesNotMatch(JSON.stringify(incomplete), /UNREADABLE_LOCK_FIXTURE|recorded PID/);

  fs.unlinkSync(io.resolve(root, file));
  assert.equal(cli(root, ['new', 'after-interruption', '--json']).status, 0);
  assert.equal(io.exists(root, file), false);
});

test('CLI partial verification exits 2 and reports pending manual evidence honestly', t => {
  const { root, spec } = fixture(t, { mode: 'light', method: 'manual' });
  const approval = cli(root, ['approve', spec.id, '--by', 'Reviewer', '--json']);
  assert.equal(approval.status, 0, approval.stderr);
  const result = cli(root, ['verify', spec.id, '--json']);
  assert.equal(result.status, 2, result.stderr);
  assert.equal(JSON.parse(result.stdout).criteria[0].result, 'not_run');
});

test('targeted status requests verification when a previously verified change has a missing or stale receipt', t => {
  const { root, spec } = fixture(t, { mode: 'light', format: 'markdown' });
  const run = args => {
    const result = cli(root, [...args, '--json']);
    assert.equal(result.status, 0, result.error?.message || result.stdout || result.stderr);
    return JSON.parse(result.stdout);
  };
  const nextAction = () => run(['status', spec.id])[0].next_action;
  run(['approve', spec.id, '--by', 'Reviewer']);
  const receipt = run(['verify', spec.id]);
  assert.equal(receipt.verdict, 'passed');
  assert.equal(nextAction(), 'review-verification');
  io.write(root, 'arithmetic.js', io.read(root, 'arithmetic.js') + '\n// Implementation edited after verification.\n');
  assert.equal(nextAction(), 'verify');
  fs.unlinkSync(io.resolve(root, spec.relative + '/.sdd/verification.json'));
  assert.equal(nextAction(), 'verify');
});

test('an unreadable receipt leaves context available and points to the history without modifying evidence', t => {
  const { root, spec } = fixture(t, { mode: 'light', format: 'markdown' });
  const run = (args, status = 0) => {
    const result = cli(root, [...args, '--json']);
    assert.equal(result.status, status, result.error?.message || result.stdout || result.stderr);
    return JSON.parse(result.stdout);
  };
  run(['approve', spec.id, '--by', 'Reviewer']);
  const receipt = run(['verify', spec.id]);
  const file = spec.relative + '/.sdd/verification.json';
  const archive = spec.relative + '/.sdd/runs/' + receipt.run_id + '/receipt.json';
  const intact = io.read(root, archive);
  const damaged = '{"broken":"UNREADABLE_RECEIPT_PAYLOAD';
  io.write(root, file, damaged);
  const status = run(['status', spec.id])[0];
  assert.equal(status.next_action, 'recover-verification');
  assert.ok(status.verification_issue.includes(file));
  assert.ok(status.verification_issue.includes(spec.relative + '/.sdd/runs/<run-id>/receipt.json'));
  const context = run(['context', spec.id]);
  assert.equal(context.recorded_verification, null);
  assert.ok(context.warnings.includes(status.verification_issue));
  assert.doesNotMatch(context.content, /UNREADABLE_RECEIPT_PAYLOAD/);
  assert.ok(run(['context', spec.id, '--inspect']).warnings.includes(status.verification_issue));
  assert.deepEqual(run(['verify', spec.id], 1), {
    code: 'INVALID_VERIFICATION_RECEIPT', error: status.verification_issue,
  });
  const close = ['close', spec.id, '--by', 'Reviewer', '--note', 'No separate contract.'];
  assert.equal(run(close, 1).code, 'INVALID_VERIFICATION_RECEIPT');
  assert.equal(io.read(root, file), damaged);
  assert.equal(io.read(root, archive), intact);

  io.write(root, file, intact);
  const rerun = run(['verify', spec.id]);
  assert.equal(rerun.verdict, 'passed');
  assert.notEqual(rerun.run_id, receipt.run_id);
  assert.equal(run(close).closure.run_id, rerun.run_id);
});

test('published tarball contains a runnable CLI, maintained parser and native exports', { timeout: 240000 }, t => {
  const repository = path.join(__dirname, '..');
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-package-'));
  t.after(() => fs.rmSync(temporary, { recursive: true, force: true }));
  function npm(args, cwd) {
    // A parent npm publish --dry-run exports npm_config_dry_run=true to lifecycle tests.
    // This smoke test must still create and install its isolated temporary artifact.
    args = [...args, '--dry-run=false', '--cache', path.join(temporary, 'npm-cache')];
    const timeout = 120000; // One offline install has taken more than 30 s on a Windows runner.
    const result = process.env.npm_execpath
      ? spawnSync(process.execPath, [process.env.npm_execpath, ...args], { cwd, encoding: 'utf8', timeout })
      : spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { cwd, encoding: 'utf8', shell: process.platform === 'win32', timeout });
    assert.equal(result.status, 0, result.stderr || String(result.error));
    return result;
  }
  const packed = npm(['pack', '--json', '--ignore-scripts', '--pack-destination', temporary], repository);
  const manifest = JSON.parse(packed.stdout)[0];
  assert.ok(manifest.files.some(file => file.path === 'lib/verification.js'));
  assert.ok(manifest.files.some(file => file.path === 'templates/agents/prompts/rpi-close.md'));
  for (const included of ['README.pt-BR.md', 'CONTRIBUTING.md', 'docs/usage.pt-BR.md', 'docs/releases.pt-BR.md', 'docs/quality-gates.pt-BR.md', 'docs/setup-documents.pt-BR.md', 'lib/documents.js', 'lib/handoff.js', 'lib/quality.js', 'templates/agents/QUALITY.md', 'templates/agents/POLICIES.md', 'templates/agents/prompts/intake.md']) {
    assert.ok(manifest.files.some(file => file.path === included), 'Missing distributable: ' + included);
  }
  assert.equal(manifest.files.some(file => file.path.startsWith('test/') || file.path.includes('.hooks/')), false);
  for (const internal of ['docs/entrega-3.0.pt-BR.md', 'docs/validation.md', 'templates/agents/.gitignore']) {
    assert.equal(manifest.files.some(file => file.path === internal), false, 'Internal/stale file in tarball: ' + internal);
  }
  const packaged = new Set(manifest.files.map(file => file.path));
  for (const file of manifest.files.filter(file => file.path.endsWith('.md'))) {
    const lines = fs.readFileSync(path.join(repository, file.path), 'utf8').split('\n');
    let fence;
    const prose = lines.filter(line => {
      const match = line.match(/^\s*(`{3,}|~{3,})/);
      if (match) {
        if (!fence) fence = match[1];
        else if (fence[0] === match[1][0] && match[1].length >= fence.length) fence = null;
        return false;
      }
      return !fence;
    }).join('\n');
    for (const match of prose.matchAll(/\]\(([^)]+)\)/g)) {
      const link = match[1].split('#')[0];
      if (!link || /^(?:https?:|mailto:)/.test(link)) continue;
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file.path), link));
      assert.ok(packaged.has(target) || [...packaged].some(name => name.startsWith(target + '/')), file.path + ': missing packaged link ' + target);
    }
  }
  const consumer = path.join(temporary, 'consumer');
  fs.mkdirSync(consumer);
  fs.writeFileSync(path.join(consumer, 'package.json'), '{"name":"sdd-smoke","version":"1.0.0","private":true}');
  // A fresh npm ci caches tarballs, but may not cache registry version metadata.
  // Supply the installed parser as a local tarball so this smoke test is truly offline.
  const parser = path.dirname(require.resolve('yaml/package.json'));
  const dependency = JSON.parse(npm(['pack', parser, '--json', '--ignore-scripts', '--pack-destination', temporary], repository).stdout)[0];
  npm(['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', path.join(temporary, dependency.filename), path.join(temporary, manifest.filename)], consumer);
  const installed = path.join(consumer, 'node_modules', 'sdd-flow', 'bin', 'cli.js');
  const workspace = path.join(temporary, 'project with spaces');
  fs.mkdirSync(workspace);
  const projectQuickstart = '# How to run the existing application.\r\n';
  fs.writeFileSync(path.join(workspace, 'QUICKSTART.md'), projectQuickstart);
  const initialized = spawnSync(process.execPath, [installed, 'init', '--harness', 'claude-code', '--json'], { cwd: workspace, encoding: 'utf8' });
  assert.equal(initialized.status, 0, initialized.stderr || initialized.stdout);
  assert.equal(fs.readFileSync(path.join(workspace, 'QUICKSTART.md'), 'utf8'), projectQuickstart);
  assert.ok(fs.existsSync(path.join(workspace, '.claude/skills/sdd-flow/SKILL.md')));
  assert.ok(fs.existsSync(path.join(workspace, 'agents/.gitignore')));
  assert.match(fs.readFileSync(path.join(workspace, 'agents/.gitignore'), 'utf8'), /\/\.sdd\/backups\//);
  const gitInit = spawnSync('git', ['init', '-q'], { cwd: workspace, encoding: 'utf8' });
  assert.equal(gitInit.status, 0, gitInit.stderr);
  const ignoredBackup = spawnSync('git', ['check-ignore', 'agents/.sdd/backups/synthetic.txt'], { cwd: workspace, encoding: 'utf8' });
  assert.equal(ignoredBackup.status, 0, ignoredBackup.stderr);
  const ignoredPrivate = spawnSync('git', ['check-ignore', 'agents/.sdd/private/harmless.md'], { cwd: workspace, encoding: 'utf8' });
  assert.equal(ignoredPrivate.status, 0, ignoredPrivate.stderr);
  fs.writeFileSync(path.join(consumer, 'node_modules/sdd-flow/templates/agents/.gitignore'), '/.sdd/backups/\n');
  fs.writeFileSync(path.join(workspace, 'agents/.gitignore'), '# Team rules\n/custom/\n');
  const updated = spawnSync(process.execPath, [installed, 'update', '--replace-managed', '--json'], { cwd: workspace, encoding: 'utf8' });
  assert.equal(updated.status, 0, updated.stderr);
  assert.equal(fs.readFileSync(path.join(workspace, 'QUICKSTART.md'), 'utf8'), projectQuickstart);
  const merged = fs.readFileSync(path.join(workspace, 'agents/.gitignore'), 'utf8');
  assert.match(merged, /\/custom\//);
  assert.match(merged, /\/specs\/\*\/\.sdd\//);
  const references = spawnSync(process.execPath, [installed, 'docs', '--types', 'ds,adr', '--json'], { cwd: workspace, encoding: 'utf8' });
  assert.equal(references.status, 0, references.stderr || references.stdout);
  assert.ok(fs.existsSync(path.join(workspace, 'docs/design-system.md')));
  assert.equal(md.load(workspace, 'docs/adr/_template.md').data.status, 'proposed');
  const created = spawnSync(process.execPath, [installed, 'new', 'smoke', '--mode', 'light', '--json'], { cwd: workspace, encoding: 'utf8' });
  assert.equal(created.status, 0, created.stderr);
  assert.equal(JSON.parse(created.stdout).id, '001-smoke');
  for (const args of [
    ['rename', '001-smoke', '--name', 'renamed', '--number', '8'],
    ['archive', '001-smoke'], ['restore', '001-smoke'],
    ['remove', '001-smoke'], ['restore', '001-smoke'],
  ]) {
    const managed = spawnSync(process.execPath, [installed, ...args, '--by', 'Tester', '--reason', 'Installed package exercise', '--json'], { cwd: workspace, encoding: 'utf8' });
    assert.equal(managed.status, 0, managed.stdout || managed.stderr);
  }
  assert.equal(YAML.parse(fs.readFileSync(path.join(workspace, 'agents/specs/008-renamed/change.yaml'), 'utf8')).id, '001-smoke');
});
