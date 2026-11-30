'use strict';

const io = require('./io');
const catalog = require('./catalog');
const project = require('./project');
const history = require('./history');

const reasons = {
  capabilities: 'current capability', decisions: 'applicable decision', context: 'explicit reference',
  sources: 'requirements source', skills: 'selected skill',
};
const kinds = { capabilities: 'capability', decisions: 'decision' };

function instructionPaths(phase) {
  const paths = [
    ['agents/RULES.md', 'core constraints'],
    ['agents/POLICIES.md', 'mandatory project-specific constraints', true],
    ['agents/PROJECT.md', 'project map and commands'],
  ];
  if (!phase || ['plan', 'validate', 'close'].includes(phase)) {
    paths.push(['agents/QUALITY.md', 'project quality policy for this phase', true]);
  }
  for (const name of phase ? [phase] : project.PHASES) {
    paths.push(['agents/prompts/rpi-' + name + '.md', 'current phase']);
  }
  return paths;
}

function* instructions(root, phase) {
  for (const [path, reason, optional] of instructionPaths(phase)) {
    if (io.exists(root, path)) yield { path, reason, content: io.read(root, path, io.MAX_REFERENCE_READ) };
    else if (!optional) yield { path, reason, content: null };
  }
}

function textDigest(content) {
  return content === null ? null : io.hash(content.replace(/\r\n/g, '\n').trim());
}

function instructionDigests(root, phase) {
  return Object.fromEntries(Array.from(instructions(root, phase), ({ path, content }) => [path, textDigest(content)]));
}

function forPhase(digests, phase) {
  if (!phase) return digests;
  const paths = instructionPaths(phase).map(([path]) => path);
  return Object.fromEntries(paths.filter(path => Object.hasOwn(digests, path)).map(path => [path, digests[path]]));
}

function* load(root, entries, skills, snapshot) {
  for (const entry of entries) {
    const { field, ref, target } = entry;
    const skill = field === 'skills' ? skills.find(item => item.name === target) : null;
    if (field === 'skills' && !skill) {
      yield { ...entry, section: null, issue: 'Unknown skill: ' + target };
      continue;
    }
    const resolved = catalog.reference(root, skill ? skill.path : ref, snapshot, { allowUnavailable: true });
    const kind = kinds[field];
    const inactive = kind && !resolved.missing && (resolved.data.kind !== kind || resolved.data.status !== 'active');
    yield {
      ...entry, path: resolved.path, section: resolved.section, reason: reasons[field],
      optional: resolved.unavailable === 'file' && catalog.historical(ref),
      issue: inactive ? resolved.path + ': selected document is not active (expected active ' + kind + ')' : resolved.issue,
      content: resolved.content,
    };
  }
}

function fingerprint(spec, entry) {
  // SPEC/TASK have separate scope and execution checks; routine task notes must not trigger context drift.
  if (entry.path === spec.relative + '/SPEC.md' || entry.path === spec.relative + '/TASK.md') return null;
  return {
    field: entry.field, target: entry.target, section: entry.section, tasks: entry.tasks,
    digest: entry.issue ? null : textDigest(entry.content),
  };
}

function baseline(root, spec) {
  const approval = spec.change?.approval;
  if (!approval) return { status: 'unapproved' };
  const reviewed = Boolean(approval.context_review);
  const file = approval.context_review || approval.snapshot;
  if (typeof file !== 'string' || !file.startsWith(project.internal(spec, 'history/')) ||
      !io.exists(root, spec.relative + '/' + file)) return { status: 'unrecorded' };
  let event;
  try { event = JSON.parse(io.read(root, spec.relative + '/' + file, io.MAX_REFERENCE_READ)); }
  catch { return { status: 'unrecorded' }; }
  if (event?.id !== spec.id || event.scope_digest !== approval.digest ||
      event.type !== (reviewed ? 'context-review' : 'approval') ||
      (reviewed && event.approval_snapshot !== approval.snapshot) || !Array.isArray(event.context_sources) ||
      event.context_sources.some(source => !source || typeof source.target !== 'string' || (source.tasks !== null && !Array.isArray(source.tasks)))) {
    return { status: 'unrecorded' };
  }
  const recordedInstructions = event.context_instructions;
  return { status: 'current', baseline: reviewed ? 'review' : 'approval', sources: event.context_sources,
    instructions: recordedInstructions && typeof recordedInstructions === 'object' && !Array.isArray(recordedInstructions)
      ? recordedInstructions : null };
}

function compare(reference, sources, task, currentInstructions, phase) {
  if (!reference.sources) return { status: reference.status, changes: [] };
  const selected = entries => entries.filter(entry => catalog.forTask(entry, task));
  const key = entry => JSON.stringify([entry.field, entry.target, entry.section]);
  const prior = new Map(selected(reference.sources).map(entry => [key(entry), entry]));
  const current = new Map(selected(sources).map(entry => [key(entry), entry]));
  const changes = [];
  for (const id of new Set([...prior.keys(), ...current.keys()])) {
    const before = prior.get(id);
    const after = current.get(id);
    if (before && after && before.digest === after.digest && (task || io.digest(before.tasks) === io.digest(after.tasks))) continue;
    const { field, target, section, tasks } = after || before;
    changes.push({ field, target, section, tasks,
      status: !after ? 'removed' : after.digest === null ? 'unavailable' : !before ? 'added' : 'changed' });
  }
  let instructionStatus = 'unrecorded';
  if (reference.instructions) {
    const before = forPhase(reference.instructions, phase);
    const after = currentInstructions;
    const changed = Object.keys({ ...before, ...after }).filter(path => before[path] !== after[path]);
    for (const path of changed) {
      changes.push({ field: 'instructions', target: path, section: null, tasks: null,
        status: after[path] == null ? 'unavailable' : before[path] === undefined ? 'added' : 'changed' });
    }
    instructionStatus = changed.length ? 'changed' : 'current';
  }
  return { status: changes.length ? 'changed' : 'current', baseline: reference.baseline, instruction_status: instructionStatus, changes };
}

function driftWarning(id, changes, task, phase = 'implement') {
  return 'Context references changed (' + changes.length + '); review sdd context ' + id +
    (phase === 'implement' ? '' : ' --phase ' + phase) + (task ? ' --task ' + task : '') + ' --inspect before editing.';
}

function acknowledge(root, id, { by, reason }) {
  if (!by?.trim() || !reason?.trim()) throw new Error('Provide --by and --reason to record the context review');
  const { check, requireValid } = require('./check');
  const { spec, contextSources } = requireValid(check(root, id, { captureContext: true }));
  if (spec.location !== 'active' || ['closed', 'cancelled'].includes(spec.change.status) || !project.approvalValid(root, spec)) {
    throw new Error('Context review requires an active change with a current scope approval');
  }
  const approval = spec.change.approval;
  const instructionInputs = instructionDigests(root);
  const freshness = compare(baseline(root, spec), contextSources, undefined, instructionInputs);
  if (freshness.status === 'current' && freshness.instruction_status === 'current') return { id: spec.id, updated: false, ...freshness };
  const event = history.record(root, spec, 'context-review', {
    by: by.trim(), reason: reason.trim(), scope_digest: approval.digest, approval_snapshot: approval.snapshot,
    previous_review: approval.context_review || null, changes: freshness.changes,
    context_sources: contextSources, context_instructions: instructionInputs,
  });
  approval.context_review = event.path;
  project.writeChange(root, spec);
  return { id: spec.id, updated: true, status: 'current', baseline: 'review', event: event.path };
}

module.exports = { instructions, textDigest, instructionDigests, forPhase, load, fingerprint, baseline, compare, driftWarning, acknowledge };
