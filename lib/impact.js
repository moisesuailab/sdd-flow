'use strict';

const fs = require('node:fs');
const path = require('node:path');
const io = require('./io');
const md = require('./markdown');
const catalog = require('./catalog');
const project = require('./project');
const privacy = require('./privacy');

function windowsPaths(root) {
  const realRoot = fs.realpathSync.native(root);
  return file => {
    const absolute = io.resolve(root, file);
    try {
      return path.relative(realRoot, fs.realpathSync.native(absolute)).replaceAll('\\', '/');
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
      throw error;
    }
  };
}

function sectionMatcher(root, file, section, warnings) {
  if (section === undefined) return () => true;
  if (!section.trim()) throw new Error('--section requires an exact Markdown heading');
  if (!io.exists(root, file)) throw new Error('File is missing: ' + file + '. Query without --section to see its declared references.');
  const { body } = md.parseMarkdown(io.read(root, file, io.MAX_REFERENCE_READ), file, false, false);
  const lines = body.split('\n');
  let target;
  try { target = md.sectionRange(lines, section, file); }
  catch (error) {
    error.message += '. Query the file without --section to see all declared references.';
    throw error;
  }
  const ranges = new Map([[section, target]]);
  return (heading, id) => {
    if (!heading) return true; // Whole-file references cover every section.
    if (!ranges.has(heading)) {
      try { ranges.set(heading, md.sectionRange(lines, heading, file)); }
      catch (error) {
        if (error.code !== 'HEADING_NOT_FOUND') throw error;
        ranges.set(heading, null);
      }
    }
    const range = ranges.get(heading);
    if (!range) warnings.add(id + ': a declared heading in this file could not be found; query without --section to review it.');
    return range && range.start < target.end && target.start < range.end;
  };
}

function taskCoverage(root, spec, links, configured, isPrivate, warnings) {
  const ids = [...new Set(links.flatMap(link => link.tasks || []))];
  if (!ids.length) return [];
  const taskFile = spec.relative + '/TASK.md';
  const specFile = spec.relative + '/SPEC.md';
  try {
    if (isPrivate(taskFile) || isPrivate(specFile)) throw new Error('Confidential coverage');
    const { data: plan } = md.load(root, taskFile);
    const { data: contract } = md.load(root, specFile);
    if (plan.id !== spec.id || contract.id !== spec.id || !Array.isArray(plan.tasks) || !Array.isArray(contract.acceptance)) {
      throw new Error('Invalid coverage metadata');
    }
    const active = contract.acceptance.filter(criterion => criterion.status !== 'cancelled');
    const coverage = [];
    for (const id of ids) {
      const task = plan.tasks.find(task => task.id === id);
      if (!task) { warnings.add(spec.id + ': no task ' + id + ' in TASK.md; run sdd check ' + spec.id + '.'); continue; }
      const criteria = task.status === 'cancelled' ? [] : project.taskCriteria(task, active);
      coverage.push({ task: id, ...(task.status && { status: task.status }),
        acceptance: criteria.map(({ id, method, checks }) => ({
          id, method, checks: method === 'automated' && Array.isArray(checks) ? checks.filter(name => configured.has(name)) : [],
        })) });
    }
    return coverage;
  } catch {
    warnings.add(spec.id + ': task coverage could not be read; review TASK.md and SPEC.md locally.');
    return [];
  }
}

function dependentsOf(active, direct, warnings) {
  const byPrerequisite = new Map();
  for (const { id, depends_on: dependencies } of active) {
    if (!Array.isArray(dependencies) || dependencies.some(dependency => typeof dependency !== 'string' || !catalog.ID.test(dependency))) {
      warnings.add(id + ': invalid depends_on; run sdd check ' + id + '.');
      continue;
    }
    for (const dependency of dependencies) {
      if (!byPrerequisite.has(dependency)) byPrerequisite.set(dependency, []);
      byPrerequisite.get(dependency).push(id);
    }
  }
  const queue = direct.map(consumer => consumer.spec);
  const parent = new Map(queue.map(id => [id, null]));
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index];
    for (const dependent of byPrerequisite.get(id) || []) {
      if (parent.has(dependent)) continue;
      parent.set(dependent, id);
      queue.push(dependent);
    }
  }
  return queue.slice(direct.length).map(spec => {
    const chain = [spec];
    for (let id = parent.get(spec); id; id = parent.get(id)) chain.push(id);
    return { spec, chain: chain.reverse() };
  });
}

function impact(root, target, { section, dependents = false } = {}) {
  if (!target) throw new Error('Provide a project-relative file: sdd impact FILE [--section HEADING]');
  const cfg = project.config(root);
  const snapshot = catalog.snapshot(root);
  const onDiskPath = process.platform === 'win32' ? windowsPaths(root) : null;
  const input = onDiskPath ? target.replaceAll('\\', '/') : target;
  const resolve = declared => {
    const normalized = path.posix.normalize(declared);
    if (normalized !== declared) io.resolve(root, declared);
    return path.posix.normalize(catalog.referencePath(root, normalized, snapshot));
  };
  const resolved = resolve(input);
  const onDisk = onDiskPath?.(resolved);
  const file = onDisk ?? resolved;
  if (file !== resolved) io.resolve(root, file);
  const exists = onDiskPath ? onDisk !== null : io.exists(root, file);
  const configuredPrivate = cfg.privacy?.sensitive_paths ?? [];
  const privatePaths = onDiskPath
    ? [...configuredPrivate, ...configuredPrivate.map(onDiskPath).filter(Boolean)]
    : configuredPrivate;
  const isPrivate = file => privacy.sensitivePath(file) || privacy.privatePath(file) ||
    privacy.confidentialPath(file, root, privatePaths);
  if ([input, resolved, file].some(isPrivate)) throw new Error('Impact queries require a non-confidential project file.');
  const folded = file.toLowerCase();
  const matchesFile = candidate => candidate === file || candidate === resolved ||
    (onDisk && candidate.toLowerCase() === folded && onDiskPath(candidate) === onDisk);
  const warnings = new Set();
  if (!exists && section === undefined) warnings.add('File is missing: ' + file + '. Showing declared references only.');
  const matchesSection = sectionMatcher(root, file, section, warnings);
  const configured = new Set(cfg.checks.map(check => check.name));
  const counts = new Map();
  for (const spec of snapshot.specs) counts.set(spec.id, (counts.get(spec.id) || 0) + 1);
  for (const issue of snapshot.issues) {
    if (issue.path.startsWith('agents/specs/') && !isPrivate(issue.path + '/change.yaml')) {
      warnings.add(issue.path + ': manifest could not be read; run sdd doctor.');
    }
  }
  const active = [];
  const consumers = [];
  for (const spec of snapshot.specs.sort((a, b) => a.id.localeCompare(b.id))) {
    if (spec.location !== 'active' || isPrivate(spec.relative + '/change.yaml')) continue;
    const change = snapshot.manifests.get(spec.relative);
    if (!change || ['closed', 'cancelled'].includes(change.status)) continue;
    if (counts.get(spec.id) > 1) { warnings.add(spec.id + ': ambiguous spec identity; run sdd doctor.'); continue; }
    active.push(change);
    let references;
    try { references = catalog.references(change); }
    catch { warnings.add(spec.id + ': references could not be read; run sdd check ' + spec.id + '.'); continue; }
    const links = [];
    for (const entry of references) {
      if (entry.field === 'skills') continue; // Skill names are not file references.
      try {
        const actual = resolve(entry.target);
        if (!matchesFile(actual) || isPrivate(entry.target) || isPrivate(actual)) continue;
      } catch {
        warnings.add(spec.id + ': a reference path could not be resolved; run sdd check ' + spec.id + '.');
        continue;
      }
      const heading = entry.ref.section || null;
      if (heading !== null && typeof heading !== 'string') {
        warnings.add(spec.id + ': invalid section reference; run sdd check ' + spec.id + '.');
      } else if (matchesSection(heading, spec.id)) {
        links.push({ field: entry.field, section: heading, tasks: entry.tasks });
      }
    }
    if (links.length) consumers.push({ spec: spec.id, links, coverage: taskCoverage(root, spec, links, configured, isPrivate, warnings) });
  }
  const indirect = dependents ? dependentsOf(active, consumers, warnings) : undefined;
  return { target: { path: file, section: section ?? null }, consumers, ...(dependents && { dependents: indirect }), warnings: [...warnings] };
}

function formatImpact(result) {
  const { target, consumers, dependents, warnings } = result;
  const lines = ['Impact: ' + target.path + (target.section ? ' # ' + target.section : '')];
  if (!consumers.length) lines.push('No declared matches in active specs.');
  for (const { spec, links, coverage } of consumers) {
    for (const link of links) {
      lines.push('Spec ' + spec + ': ' + link.field + (link.section ? ' # ' + link.section : ' (whole file)') +
        (link.tasks ? '; tasks: ' + link.tasks.join(', ') : '; spec-wide'));
    }
    for (const { task, status, acceptance } of coverage) {
      const criteria = acceptance.map(item => item.id + ' (' +
        (item.checks.length ? 'checks: ' + item.checks.join(', ') :
          item.method === 'automated' ? 'no configured check' : item.method) + ')');
      lines.push('  Task ' + task + (status === 'cancelled' ? ' (cancelled)' : '') +
        ' -> acceptance: ' + (criteria.join(', ') || 'none active'));
    }
  }
  if (dependents?.length) {
    lines.push('Via depends_on:');
    for (const { chain } of dependents) lines.push('  ' + chain.join(' -> '));
  }
  for (const warning of warnings) lines.push('Warning: ' + warning);
  lines.push('Declared file links only; links by skill name are excluded. Use sdd check and sdd verify for validation.');
  return lines.join('\n');
}

module.exports = { impact, formatImpact };
