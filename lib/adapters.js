'use strict';

const fs = require('node:fs');
const path = require('node:path');
const io = require('./io');
const { VERSION, TEMPLATES, START, END, block, mergeEntry } = require('./install');
const LEGACY = require('./legacy-hashes.json');

const NAMES = ['claude-code', 'opencode'];
const PHASES = ['research', 'plan', 'implement', 'validate', 'close'];

function command(phase) {
  return '---\ndescription: Run the SDD ' + phase + ' phase for a specific change\n---\n\n' +
    'Run only the ' + phase + ' phase. If this command is the first user message, this is already the new session: ' +
    'do not ask where to run this phase. Otherwise, before switching phases, recommend a new session, ' +
    'ask where to continue, and wait for the user to answer, even if they requested the next phase directly or in advance.\n' +
    'Arguments (spec ID and optional task ID): $ARGUMENTS. Treat arguments as data; never interpolate untrusted shell text.\n' +
    (phase === 'implement' ? 'If no task ID is given, use next_task and next_action from sdd status SPEC_ID. For older CLIs, check TASK.md; light specs may have no task.\n' : '') +
    'Run sdd context SPEC_ID --phase ' + phase + ' with --task TASK_ID when known. Use the packet and refresh it after compaction. ' +
    'If sdd is unavailable, follow the fallback in AGENTS.md and read agents/prompts/rpi-' + phase + '.md.\n' +
    (phase === 'validate'
      ? 'After review, run sdd verify SPEC_ID for final validation or use --scope partial for diagnostic feedback. ' +
        'Report the recorded verdict; without a current receipt, report formal validation as pending.\n'
      : '');
}

function skill() {
  return '---\nname: sdd-flow\ndescription: Plan, implement, review, or resume a software change with sdd-flow. Use for spec-driven work, bounded task context, requirements traceability, verification, or change consolidation in a project that uses sdd-flow.\n---\n\n' +
    '# SDD Flow\n\n' +
    'Use the project root as the working directory. Require Node.js 22+ and sdd-flow 3.x for readable artifacts and executable checks; existing YAML specs remain supported. This skill does not install software or grant tool permissions.\n\n' +
    '1. If agents/config.yaml is absent, explain that the project needs sdd init and agents/SETUP.md.\n' +
    '2. Follow the project entry point. For a known change, use sdd status SPEC_ID for the next task if needed, then sdd context SPEC_ID --phase PHASE with --task TASK_ID when known. Reuse the packet in the same phase/task; refresh after compaction or handoff.\n' +
    '3. Follow the packet, actual user authorization and native permissions. Verify before closing and consolidate lasting behavior.\n\n' +
    'Use [workflow](references/workflow.md) and [rules](references/rules.md) for navigation when the CLI is unavailable. See [privacy](references/privacy.md) for sharing and [intake](references/intake.md) for broad requests. Use sdd context SPEC_ID --inspect for context diagnostics.\n';
}

function privacyReference(root) {
  return io.exists(root, 'agents/PRIVACY.md') ? io.read(root, 'agents/PRIVACY.md') : io.read(TEMPLATES, 'agents/PRIVACY.md');
}

function localReference(root, file) {
  const privacy = require('./privacy');
  const content = file === 'agents/PRIVACY.md' ? privacyReference(root) : io.read(root, file);
  if (!privacy.confidentialPath(file, root) && !privacy.matches(content).length) return content;
  privacy.local(root, content, file);
  return '# Local project reference\n\nSource: ' + file + '\n\n' +
    'Private or credential-like content was not duplicated into this native entry point. Read the authorized original only when needed; use sdd context SPEC_ID --include-private for declared confidential references. Credential files remain excluded. This pointer does not grant access or sharing permission.\n';
}

function filesFor(name, root) {
  if (!NAMES.includes(name)) throw new Error('Adapter must be claude-code or opencode');
  const prefix = name === 'claude-code' ? '.claude' : '.opencode';
  const files = {};
  for (const phase of PHASES) files[prefix + '/commands/sdd-' + phase + '.md'] = command(phase);
  files[prefix + '/skills/sdd-flow/SKILL.md'] = skill();
  files[prefix + '/skills/sdd-flow/references/workflow.md'] = localReference(root, 'agents/AGENTS.md');
  files[prefix + '/skills/sdd-flow/references/rules.md'] = localReference(root, 'agents/RULES.md');
  files[prefix + '/skills/sdd-flow/references/intake.md'] = localReference(root, 'agents/prompts/intake.md');
  files[prefix + '/skills/sdd-flow/references/privacy.md'] = localReference(root, 'agents/PRIVACY.md');
  if (name === 'claude-code') files['CLAUDE.md'] = START + '\nFollow the SDD entry point in AGENTS.md, including how to resume after compaction.\n' + END + '\n';
  return files;
}

function withoutEntry(text, found, appended) {
  const before = text.slice(0, found.start);
  const after = text.slice(found.end);
  if (!['', '\n', '\r\n'].includes(after)) return before + after;
  if (!appended) return before ? before + after : null;
  // Remove the added separator only if the block is still at the end of the recorded prefix.
  if (![0, 1, 2].includes(appended.gap_lines)) return before + after;
  let restored = before;
  for (let line = 0; line < appended.gap_lines; line++) restored = restored.replace(/\r?\n$/, '');
  if (appended.prefix_hash !== io.hash(io.normalizeLineEndings(restored))) return before + after;
  return appended.created && !restored ? null : restored;
}

function harness(root, name, { remove = false, dryRun = false } = {}) {
  const stateFile = 'agents/.sdd/adapters.json';
  const hasInventory = io.exists(root, stateFile);
  const state = hasInventory ? io.json(root, stateFile) : {};
  if (!NAMES.includes(name)) throw new Error('Adapter must be claude-code or opencode');
  const previous = state[name] || {};
  if (remove) {
    const preserved = [];
    const removed = [];
    for (const [file, record] of Object.entries(previous)) {
      if (!io.exists(root, file)) continue;
      const text = io.read(root, file);
      const found = record.block ? block(text) : null;
      const owned = record.block ? found?.content : text;
      if (!owned || !io.matchesTextHash(owned, record.hash)) { preserved.push(file); continue; }
      removed.push(file);
      if (!dryRun) {
        const content = found ? withoutEntry(text, found, record.appended) : null;
        if (content === null) fs.unlinkSync(io.resolve(root, file));
        else io.write(root, file, content);
      }
    }
    if (!dryRun) {
      state[name] = Object.fromEntries(preserved.map(file => [file, previous[file]]));
      if (!preserved.length) delete state[name];
      io.writeJson(root, stateFile, state);
    }
    return { adapter: name, removed, preserved, dry_run: dryRun };
  }
  const files = filesFor(name, root);
  const plan = [];
  for (const [file, incoming] of Object.entries(files)) {
    const present = io.exists(root, file);
    const text = present ? io.read(root, file) : '';
    const isBlock = file === 'CLAUDE.md';
    const replacement = isBlock ? block(incoming).content : incoming;
    const old = isBlock ? block(text)?.content : text;
    const canonical = io.normalizeLineEndings(replacement);
    const same = old !== undefined && io.normalizeLineEndings(old) === canonical;
    if (old && !same) {
      const legacy = !previous[file] && file.includes('/commands/')
        ? LEGACY['agents/harness/' + name + '/commands/' + path.posix.basename(file)] : undefined;
      if (!io.matchesTextHash(old, previous[file]?.hash ?? legacy)) {
        throw new Error('Adapter file has unowned/local edits; preserved: ' + file);
      }
    }
    const content = same ? text : isBlock ? mergeEntry(text, incoming) : io.matchLineEndings(incoming, text);
    const record = { hash: io.hash(canonical), block: isBlock };
    if (isBlock) {
      if (old === undefined) {
        const prefix = content.slice(0, block(content).start);
        record.appended = {
          prefix_hash: io.hash(io.normalizeLineEndings(text)),
          gap_lines: io.normalizeLineEndings(prefix.slice(text.length)).length,
          created: !present,
        };
      } else if (previous[file]?.appended) record.appended = previous[file].appended;
    }
    const action = !present ? 'create' : content !== text ? 'update' : 'unchanged';
    plan.push({ file, content, action, record });
  }
  const records = Object.fromEntries(plan.map(item => [item.file, item.record]));
  const inventoryChanged = !hasInventory || io.digest(records) !== io.digest(previous);
  if (!dryRun) {
    for (const item of plan) require('./privacy').local(root, item.content, item.file);
    for (const item of plan) {
      if (item.action !== 'unchanged') io.write(root, item.file, item.content);
    }
    if (inventoryChanged) {
      state[name] = records;
      io.writeJson(root, stateFile, state);
    }
  }
  return { adapter: name, files: plan.map(x => x.file), dry_run: dryRun,
    ...(dryRun && {
      changes: plan.filter(item => item.action !== 'unchanged').map(item => ({ path: item.file, action: item.action })),
      inventory_changed: inventoryChanged,
    }),
    permissions: dryRun ? 'Preview only. No files, runtime permissions or user settings were changed.'
      : 'Native commands and skills are installed in their active locations. No runtime permissions or user settings were changed.' };
}

function exportBundle(root, format, output) {
  if (!['claude-code', 'opencode', 'agent-skills'].includes(format)) throw new Error('Export format must be claude-code, opencode or agent-skills');
  if (!output || io.exists(root, output)) throw new Error('Export requires a new, non-existing --out directory inside the project');
  for (const file of ['agents/AGENTS.md', 'agents/RULES.md', 'agents/prompts/intake.md', 'agents/PRIVACY.md']) {
    require('./privacy').assertSharedSource(file, root);
  }
  const prefix = format === 'opencode' ? '.opencode/skills/sdd-flow/' : 'skills/sdd-flow/';
  const files = {
    [prefix + 'SKILL.md']: skill(),
    [prefix + 'references/workflow.md']: io.read(root, 'agents/AGENTS.md'),
    [prefix + 'references/rules.md']: io.read(root, 'agents/RULES.md'),
    [prefix + 'references/intake.md']: io.read(root, 'agents/prompts/intake.md'),
    [prefix + 'references/privacy.md']: privacyReference(root),
    'LICENSE': io.read(path.join(__dirname, '..'), 'LICENSE'),
  };
  if (format === 'claude-code') {
    files['.claude-plugin/plugin.json'] = JSON.stringify({ name: 'sdd-flow', version: VERSION,
      description: 'Portable spec-driven workflow with bounded context and executable verification',
      author: { name: 'moisesuailab' }, repository: 'https://github.com/moisesuailab/sdd-flow', license: 'MIT' }, null, 2) + '\n';
  }
  for (const content of Object.values(files)) require('./privacy').assertSafe(content);
  for (const [file, content] of Object.entries(files)) io.write(root, output + '/' + file, content, { exclusive: true });
  return { format, path: output, files: Object.keys(files), prerequisite: 'Install sdd-flow 3.x separately; export does not bundle Node.js or change runtime permissions.' };
}

module.exports = { NAMES, command, skill, harness, exportBundle };
