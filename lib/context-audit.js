'use strict';

const path = require('node:path');
const io = require('./io');
const history = require('./history');
const project = require('./project');
const catalog = require('./catalog');
const guidance = require('./context-sources');
const privacy = require('./privacy');

function record(root, spec, packet, provenance) {
  const event = history.record(root, spec, 'context', {
    phase: packet.phase, task: packet.task, approval: packet.approval, ...provenance,
    context_digest: io.hash(packet.content), credentials_redacted: packet.privacy.credentials_redacted,
    documents: packet.entries.map(({ path, section, reason, content }) => ({
      path, section, reason, digest: io.hash(content.trim()),
    })),
  });
  return path.posix.basename(event.path, '.json').slice('context-'.length);
}

function link(root, spec, { scopeDigest, contextSources, contextIds = [], reviewedPaths = [], by }) {
  if (!contextIds.length && !reviewedPaths.length && by === undefined) return null;
  if (!contextIds.length) throw new Error('Diff review requires a recorded --context-id');
  if ((reviewedPaths.length && !by?.trim()) || (by !== undefined && !reviewedPaths.length)) {
    throw new Error('Use --reviewed-path and --by together for a declared diff review');
  }
  let instructions;
  const contexts = [...new Set(contextIds)].map(id => {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw new Error('Invalid context ID: ' + id);
    const file = project.internal(spec, 'history/context-' + id + '.json');
    const relative = spec.relative + '/' + file;
    if (!io.exists(root, relative)) throw new Error('Context record not found for this change: ' + id);
    const content = io.read(root, relative, io.MAX_REFERENCE_READ);
    const event = JSON.parse(content);
    if (event?.schema_version !== 2 || event.type !== 'context' || event.id !== spec.id ||
        ![event.context_digest, event.scope_digest, event.sources_digest].every(digest => /^[0-9a-f]{64}$/.test(digest)) ||
        !project.PHASES.includes(event.phase)) {
      throw new Error('Invalid context record for this change: ' + id);
    }
    const taskSources = contextSources.filter(source => catalog.forTask(source, event.task));
    const instructionMatch = event.instructions_digest ? event.instructions_digest === io.digest(
      guidance.forPhase(instructions ??= guidance.instructionDigests(root), event.phase)
    ) : null;
    return { context_id: id, phase: event.phase, task: event.task, record_digest: io.hash(content),
      scope_matches: event.scope_digest === scopeDigest, declared_sources_match: event.sources_digest === io.digest(taskSources),
      ...(instructionMatch !== null && { instructions_match: instructionMatch }) };
  });
  const paths = reviewedPaths.map(file => {
    io.resolve(root, file);
    privacy.assertReference(file, root);
    return path.posix.normalize(file);
  });
  return { contexts, ...(paths.length && { diff_review: { by: by.trim(), paths: [...new Set(paths)] } }) };
}

module.exports = { record, link };
