'use strict';

const io = require('./io');
const md = require('./markdown');
const project = require('./project');
const catalog = require('./catalog');
const { currentReceipt, readReceipt, outdatedReceipt } = require('./verification');

const OUTDATED = { verification: 'outdated' };

// A saved success must not read as the current result while the scope waits for a new approval.
function savedState(root, spec) {
  try {
    return outdatedReceipt(root, spec, readReceipt(root, spec)) ? OUTDATED : {};
  } catch {
    return {}; // A damaged receipt is reported as recover-verification.
  }
}

function next(root, spec, approved) {
  if (spec.legacy || spec.location !== 'active' || ['closed', 'cancelled'].includes(spec.change.status)) return {};
  const next_task = null;
  const cfg = project.config(root);
  if (!approved && (cfg.approval === 'required' || spec.change.mode === 'rigorous')) {
    // Models that did not know the command wrote the approval into change.yaml by hand.
    const record_approval = 'Only after the user authorizes this scope: sdd approve ' + spec.id + ' with their name in --by. Editing files does not approve.';
    return { next_task, next_action: 'review-scope', record_approval, ...savedState(root, spec) };
  }
  const blocked = spec.change.depends_on.filter(id => catalog.dependency(root, id).change?.status !== 'closed');
  if (blocked.length) return { next_task, next_action: 'resolve-dependencies', blocked_by: blocked };

  const file = spec.relative + '/TASK.md';
  const tasks = io.exists(root, file) ? md.load(root, file).data.tasks : [];
  const done = new Set(tasks.filter(task => task.status === 'done').map(task => task.id));
  const open = tasks.filter(task => ['in_progress', 'pending'].includes(task.status));
  const ready = open.filter(task => task.depends_on.every(id => done.has(id)));
  const task = ready.find(item => item.status === 'in_progress') || ready[0];
  if (task) return { next_task: task.id, next_action: 'implement' };
  if (open.length) return {
    next_task, next_action: 'resolve-dependencies',
    blocked_by: [...new Set(open.flatMap(task => task.depends_on.filter(id => !done.has(id))))],
  };
  try {
    if (['verified', 'implemented'].includes(spec.change.status)) {
      currentReceipt(root, spec);
      return { next_task, next_action: 'review-verification' };
    }
    if (spec.change.status === 'implementing') readReceipt(root, spec);
  } catch (error) {
    if (error.code === 'INVALID_VERIFICATION_RECEIPT') {
      return { next_task, next_action: 'recover-verification', verification_issue: error.message };
    }
    return { next_task, next_action: 'verify', ...(error.outdated && OUTDATED) };
  }
  return { next_task, next_action: tasks.length ? 'verify' : spec.change.mode === 'light' ? 'implement' : 'review-scope' };
}

module.exports = { next };
