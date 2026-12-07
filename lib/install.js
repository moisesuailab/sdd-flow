'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const io = require('./io');
const md = require('./markdown');
const project = require('./project');
const catalog = require('./catalog');
const { check } = require('./check');

const TEMPLATES = path.join(__dirname, '..', 'templates');
const VERSION = require('../package.json').version;
const LEGACY = require('./legacy-hashes.json');
// Exact uncustomized policy shipped in the earlier 3.0 preview; preserve every customized variant.
const PREVIEW_PRIVACY_HASH = '546dadfe44095795d95b7b38cb26e61944c76ee28d83b240783f86bc0ad11ab6';
const START = '<!-- sdd-flow:start -->';
const END = '<!-- sdd-flow:end -->';

function block(content) {
  const start = content.indexOf(START);
  const end = content.indexOf(END);
  if (start < 0 && end < 0) return null;
  if (start < 0 || end < start || content.indexOf(START, start + START.length) >= 0 || content.indexOf(END, end + END.length) >= 0) {
    throw new Error('Malformed SDD managed block; restore its markers before updating');
  }
  return { start, end: end + END.length, content: content.slice(start, end + END.length) };
}

function mergeEntry(existing, incoming) {
  const replacement = block(incoming);
  if (!replacement) throw new Error('Distributed entry point has no managed block');
  const old = block(existing);
  if (old) {
    if (io.normalizeLineEndings(old.content) === io.normalizeLineEndings(replacement.content)) return existing;
    return existing.slice(0, old.start) + io.matchLineEndings(replacement.content, old.content) + existing.slice(old.end);
  }
  const eol = existing.match(/\r?\n/)?.[0] || incoming.match(/\r?\n/)?.[0] || '\n';
  let gap = '';
  if (existing && !/(?:\r?\n){2}$/.test(existing)) gap = existing.endsWith('\n') ? eol : eol + eol;
  return existing + gap + io.matchLineEndings(replacement.content, eol) + eol;
}

function refuseForeignConfig(root) {
  if (io.exists(root, 'agents/.sdd/installed.json') || !io.exists(root, 'agents/config.yaml')) return;
  // Install preserves an existing config, and one from another tool would then break every command.
  let schema;
  try { schema = md.parseYaml(io.read(root, 'agents/config.yaml'), 'agents/config.yaml')?.schema_version; } catch { /* unreadable as an sdd-flow config */ }
  if (schema !== 2) throw new Error('agents/config.yaml already exists and is not an sdd-flow schema 2 config. Move or rename it and run the command again.');
}

function install(root, { update = false, dryRun = false, replaceManaged = false } = {}) {
  refuseForeignConfig(root);
  const stateFile = 'agents/.sdd/installed.json';
  const state = io.exists(root, stateFile) ? io.json(root, stateFile) : { schema_version: 2, files: {} };
  if (state.schema_version !== 2 || !state.files || typeof state.files !== 'object') throw new Error('Invalid installation inventory');
  const userFiles = new Set(['agents/config.yaml', 'agents/PROJECT.md', 'agents/POLICIES.md', 'agents/QUALITY.md', 'agents/PRIVACY.md', 'agents/DECISIONS.md', 'agents/.gitignore']);
  const plan = [];
  const conflicts = [];
  for (const template of io.walk(TEMPLATES)) {
    if (template === 'agents/.gitignore') continue; // Ignore stale source copies; _gitignore is canonical.
    const relative = template === 'agents/_gitignore' ? 'agents/.gitignore' : template;
    const incoming = io.read(TEMPLATES, template);
    const present = io.exists(root, relative);
    const previous = present ? io.read(root, relative) : '';
    let content = io.matchLineEndings(incoming, previous);
    let action = present ? 'unchanged' : 'create';
    let managed = !userFiles.has(relative);
    if (relative === 'agents/.gitignore' && present) {
      // CRLF checkouts (Windows autocrlf) must neither defeat idempotency nor mix line endings into the team's file.
      const eol = previous.includes('\r\n') ? '\r\n' : '\n';
      const have = new Set(previous.split(/\r?\n/));
      const missing = incoming.split(/\r?\n/).filter(line => line.trim() && !have.has(line));
      content = previous + (missing.length ? eol + '# sdd-flow: local execution artifacts' + eol + missing.join(eol) + eol : '');
      action = missing.length ? 'merge-ignore' : 'preserve';
    } else if (relative === 'agents/SETUP.md' && !present && (state.files[relative] || update)) {
      action = 'preserve';
      managed = false;
      content = '';
    } else if (relative === 'agents/PRIVACY.md' && present && previous !== content && io.matchesTextHash(previous, PREVIEW_PRIVACY_HASH)) {
      action = 'update-default-policy';
    } else if (!managed && present) {
      action = 'preserve';
      content = previous;
    } else if (relative === 'AGENTS.md') {
      const old = block(previous);
      const expected = state.files[relative]?.hash;
      const knownLegacy = present && io.matchesTextHash(previous, LEGACY[relative]);
      if (!knownLegacy) content = mergeEntry(previous, incoming);
      if (previous !== content) {
        // Markers delimit the block but cannot establish which version, if any, owns it.
        const needsOwnership = expected || (old && !knownLegacy);
        if (present && needsOwnership && !replaceManaged && !io.matchesTextHash(old?.content ?? previous, expected)) {
          action = 'conflict';
        } else action = knownLegacy ? 'migrate-legacy' : present ? 'merge-entry' : 'create';
      }
    } else if (present && managed && io.normalizeLineEndings(previous) !== io.normalizeLineEndings(incoming)) {
      const expected = state.files[relative]?.hash;
      const owned = io.matchesTextHash(previous, expected);
      const legacy = io.matchesTextHash(previous, LEGACY[relative]);
      if (relative === 'QUICKSTART.md' && !expected && !legacy) {
        // An existing project may already use this name for its own quick start.
        action = 'preserve';
        managed = false;
        content = previous;
      } else action = owned || legacy || replaceManaged ? 'update' : 'conflict';
    }
    if (action === 'conflict') conflicts.push(relative);
    plan.push({ path: relative, action, content, previous, managed });
  }
  if (dryRun) return { version: VERSION, dry_run: true, conflicts, files: plan.map(({ path, action }) => ({ path, action })) };
  if (conflicts.length) throw new Error('Customized/unowned workflow files were preserved. Review sdd update --dry-run; use --replace-managed only after review (backups are created):\n' + conflicts.join('\n'));
  for (const item of plan) if (!['unchanged', 'preserve'].includes(item.action)) require('./privacy').guardWrite(item.path, item.content, root);
  const backupId = new Date().toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomUUID().slice(0, 8);
  for (const item of plan) {
    if (!['unchanged', 'preserve'].includes(item.action)) {
      if (io.exists(root, item.path)) io.write(root, 'agents/.sdd/backups/' + backupId + '/' + item.path, item.previous);
      io.write(root, item.path, item.content);
    }
    if (item.managed) {
      const owned = item.path === 'AGENTS.md' ? block(item.content).content : item.content;
      state.files[item.path] = { hash: io.hash(io.normalizeLineEndings(owned)) };
    }
  }
  for (const directory of ['agents/specs', 'agents/archive', 'agents/current', 'agents/decisions', 'agents/skills']) {
    fs.mkdirSync(io.resolve(root, directory), { recursive: true });
  }
  state.version = VERSION;
  io.writeJson(root, stateFile, state);
  return { version: VERSION, update, backup: 'agents/.sdd/backups/' + backupId, files: plan.map(({ path, action }) => ({ path, action })) };
}

function currentAdapterText(file) {
  const adapters = require('./adapters');
  const phase = /\/commands\/sdd-([a-z]+)\.md$/.exec(file)?.[1];
  return phase ? adapters.command(phase) : file.endsWith('/skills/sdd-flow/SKILL.md') ? adapters.skill() : null;
}

function doctor(root, { onProgress, summary = false } = {}) {
  const errors = [];
  const warnings = [];
  const details = {};
  const lock = io.lockInfo(root);
  if (lock) {
    details.lock = lock;
    const owner = lock.pid ? ' (recorded PID ' + lock.pid + ')' : '';
    warnings.push('SDD mutation lock present: ' + lock.path + owner +
      '. If interrupted, confirm no SDD process is running in this checkout before removing it.');
  }
  try {
    onProgress?.('Checking project configuration and skills...');
    details.config = project.config(root);
    for (const file of ['AGENTS.md', 'agents/AGENTS.md', 'agents/RULES.md', 'agents/PROJECT.md']) {
      if (!io.exists(root, file)) errors.push('Missing ' + file);
    }
    if (io.exists(root, 'agents/PROJECT.md') && /\[FILL:|\[TODO:/.test(io.read(root, 'agents/PROJECT.md'))) errors.push('Complete agents/PROJECT.md setup');
    if (io.exists(root, 'agents/SETUP.md')) warnings.push('SETUP.md remains available; remove it after completing project setup');
    details.skills = project.skills(root);
    onProgress?.('Scanning workflow artifacts for privacy issues...');
    const privacy = require('./privacy');
    details.privacy = privacy.scan(root, { gitTimeout: 15000 });
    for (const finding of details.privacy.findings) {
      if (privacy.isUninspected(finding)) warnings.push(finding.message);
    }
    if (details.privacy.findings.some(item => !privacy.isUninspected(item))) {
      warnings.push('Potentially sensitive or private workflow artifacts found; run sdd privacy --json and review paths without sharing their values.');
    }
    onProgress?.('Validating active and archived specs...');
    const snapshot = catalog.snapshot(root);
    const identifiers = new Set();
    details.specs = [];
    for (const spec of snapshot.specs) {
      if (identifiers.has(spec.id)) errors.push('Duplicate active/archive spec ID: ' + spec.id);
      identifiers.add(spec.id);
      try {
        const loaded = project.loadSpec(root, spec.id, { snapshot });
        if (loaded.legacy) warnings.push('Legacy spec requires migration: ' + spec.id);
        else {
          const result = check(root, spec.id, { snapshot });
          details.specs.push({ id: spec.id, status: loaded.change.status, valid: result.valid });
          if (!result.valid) warnings.push(spec.id + ': ' + result.errors.join('; '));
        }
      } catch (error) { errors.push(spec.id + ': ' + error.message); }
    }
    onProgress?.('Checking installation files and adapters...');
    if (io.exists(root, 'agents/.sdd/installed.json')) {
      const state = io.json(root, 'agents/.sdd/installed.json');
      for (const [file, record] of Object.entries(state.files)) {
        if (file === 'agents/SETUP.md' && !io.exists(root, file)) continue;
        if (!io.exists(root, file)) { errors.push('Managed file is missing: ' + file); continue; }
        const source = io.read(root, file);
        const content = file === 'AGENTS.md' ? block(source)?.content : source;
        if (!content || !io.matchesTextHash(content, record.hash)) warnings.push('Managed file has local edits: ' + file);
      }
    } else warnings.push('Installation inventory missing; use sdd update --dry-run');
    details.retention = require('./management').inspect(root, snapshot);
    for (const item of details.retention.missing) warnings.push('Missing spec content: ' + item.id + '; use sdd reconcile --dry-run');
    for (const item of details.retention.updates) warnings.push('Observed spec inventory needs reconciliation: ' + item.id);
    for (const item of details.retention.issues) warnings.push(item.spec + ': ' + item.kind + ' ' + item.target);
    if (io.exists(root, 'agents/.sdd/adapters.json')) {
      const adapters = io.json(root, 'agents/.sdd/adapters.json');
      for (const [name, files] of Object.entries(adapters)) {
        let differ = 0;
        for (const [file, record] of Object.entries(files)) {
          if (!io.exists(root, file)) { errors.push(name + ': missing active adapter file ' + file); continue; }
          const text = io.read(root, file);
          const actual = record.block ? block(text)?.content : text;
          if (!actual || !io.matchesTextHash(actual, record.hash)) warnings.push(name + ': adapter file has local edits: ' + file);
          else {
            const current = currentAdapterText(file);
            if (current && io.normalizeLineEndings(actual) !== io.normalizeLineEndings(current)) differ++;
          }
          const canonical = file.endsWith('/references/rules.md') ? 'agents/RULES.md'
            : file.endsWith('/references/workflow.md') ? 'agents/AGENTS.md' : null;
          if (canonical && io.normalizeLineEndings(text) !== io.normalizeLineEndings(io.read(root, canonical))) {
            warnings.push(name + ': rerun sdd harness to refresh ' + file);
          }
        }
        if (differ) warnings.push(name + ': ' + differ + (differ === 1 ? ' adapter file differs' : ' adapter files differ') + ' from this CLI version; rerun sdd harness ' + name);
      }
    }
    if (io.exists(root, 'agents/harness')) warnings.push('Legacy harness templates remain. Review old active settings/hooks manually; v2 does not silently remove existing permission controls.');
  } catch (error) { errors.push(error.message); }
  return { valid: !errors.length, errors, warnings, ...(!summary && { details }) };
}

function migrate(root, id, { dryRun = false, readable = false } = {}) {
  if (readable) return require('./adopt-readable').adopt(root, id, { dryRun });
  const spec = project.loadSpec(root, id);
  if (!spec.legacy) return { id: spec.id, migrated: false, reason: 'Already uses schema 2' };
  if (!io.exists(root, spec.relative + '/SPEC.md')) throw new Error('Cannot migrate ' + spec.id + ': ' + spec.relative + '/SPEC.md is missing. Restore it, or archive/remove this empty spec folder.');
  const files = [];
  for (const [name, artifact] of [['SPEC.md', 'spec'], ['TASK.md', 'tasks'], ['RESEARCH.md', 'research']]) {
    const file = spec.relative + '/' + name;
    if (!io.exists(root, file)) continue;
    const original = io.read(root, file);
    const document = md.parseMarkdown(original, file, false);
    if (!document.legacy) continue;
    const data = { schema_version: 2, artifact, id: spec.id, legacy: true };
    if (artifact === 'spec') { data.requirements = []; data.acceptance = []; }
    if (artifact === 'tasks') {
      data.tasks = [...document.body.matchAll(/^- \[([ x-])\]\s+(T\d+)\s*[—–-]\s*(.+)$/gm)].map(match => ({
        id: match[2], title: match[3], status: match[1] === 'x' ? 'done' : match[1] === '-' ? 'cancelled' : 'pending',
        covers: [], depends_on: [], verify: '',
      }));
    }
    files.push({ path: file, previous: original, content: md.markdown(data, document.body) });
  }
  const change = { schema_version: 2, id: spec.id, title: spec.id.replace(/^\d+-/, ''), mode: 'standard', status: 'draft',
    capabilities: [], decisions: [], skills: [], depends_on: [], context: [], sources: [], approval: null };
  if (dryRun) return { id: spec.id, dry_run: true, files: files.map(f => f.path), review_required: true };
  const backup = 'agents/.sdd/backups/migrate-' + crypto.randomUUID();
  for (const file of files) {
    io.write(root, backup + '/' + file.path, file.previous);
    io.write(root, file.path, file.content);
  }
  project.writeChange(root, { ...spec, change });
  return { id: spec.id, migrated: true, backup, review_required: true,
    next: 'Preserved legacy bodies. Review requirements/acceptance/covers/verify, remove legacy: true after normalization, then run sdd check. No approval or test evidence was fabricated.' };
}

function migrateSkills(root, { dryRun = false } = {}) {
  const migrated = [];
  const skipped = [];
  const backup = 'agents/.sdd/backups/migrate-skills-' + crypto.randomUUID();
  for (const file of project.skillPaths(root)) {
    const original = io.read(root, file);
    const document = md.parseMarkdown(original, file, false);
    if (!document.legacy) continue;
    const name = path.posix.basename(path.posix.dirname(file));
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || name.length > 64) {
      skipped.push({ path: file, reason: 'Folder name is not a valid skill name; rename the folder, then rerun' });
      continue;
    }
    const when = document.body.match(/^#{2,3}[ \t]+When to use[^\n]*\n+([\s\S]*?)(?=\n#{1,6}[ \t]|(?![\s\S]))/im)?.[1].replace(/\s+/g, ' ').trim();
    const description = when ? (when.length > 1000 ? when.slice(0, 997) + '...' : when) : 'Legacy skill ' + name + '. Review and replace this description.';
    migrated.push({ path: file, name, description });
    if (dryRun) continue;
    io.write(root, backup + '/' + file, original);
    io.write(root, file, md.markdown({ name, description }, document.body));
  }
  return { dry_run: dryRun, skills: migrated, skipped, ...(!dryRun && migrated.length && { backup }),
    next: 'Review each description: it controls when the skill is selected. Then run sdd doctor.' };
}

module.exports = { TEMPLATES, VERSION, START, END, block, mergeEntry, refuseForeignConfig, install, doctor, migrate, migrateSkills };
