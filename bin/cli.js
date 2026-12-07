#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const { parseArgs } = require('node:util');
const io = require('../lib/io');
const project = require('../lib/project');
const validation = require('../lib/check');
const lifecycle = require('../lib/verification');
const installation = require('../lib/install');
const adapters = require('../lib/adapters');

const HELP = [
  'sdd-flow ' + installation.VERSION + ' — portable, evidence-based spec-driven development',
  '',
  'sdd init [--mode light|standard|rigorous] [--harness claude-code|opencode] [--docs]',
  'sdd docs [--types prd,roadmap,sd,ds,adr] [--dry-run]',
  'sdd new <name> [--mode light|standard|rigorous]',
  'sdd context <spec> [--phase implement] [--task T01] [--inspect|--record] [--include-private] [--max-bytes N] [--budget-mode warn|strict]',
  'sdd context <spec> --acknowledge --by <name> --reason <reason>',
  'sdd impact <file> [--section HEADING] [--dependents] [--json]',
  'sdd skills list | show <name> | migrate [--dry-run]',
  'sdd check <spec> [--phase plan|implement|validate|close] [--final] [--json]',
  'sdd approve <spec> --by <name>',
  'sdd revise <spec> --by <name> --reason <reason> [--dry-run]',
  'sdd evidence <spec> [--out path.json]',
  'sdd handoff <spec>',
  'sdd verify <spec> [--scope full|partial] [--evidence path.json] [--handoff path.json] [--run-external]',
  '                  [--context-id ID ...] [--reviewed-path FILE ... --by <name>]',
  'sdd close <spec> --by <name> [--note reason] [--archive]',
  'sdd reopen <spec> --by <name> --reason <reason>',
  'sdd cancel <spec> --by <name> --reason <reason>',
  'sdd rename <spec> [--name folder-name] [--number N] --by <name> --reason <reason> [--dry-run]',
  'sdd archive <spec> --by <name> --reason <reason> [--dry-run]',
  'sdd restore <spec> [--name folder-name] --by <name> --reason <reason> [--dry-run]',
  'sdd remove <spec> --by <name> --reason <reason> [--permanent] [--dry-run]',
  'sdd reconcile [--dry-run]',
  'sdd status [<spec>] [--all] [--json]',
  'sdd doctor [--summary] [--json]',
  'sdd privacy [--staged] [--json]',
  'sdd update [--dry-run] [--replace-managed]',
  'sdd migrate <spec> [--readable] [--dry-run]',
  'sdd harness <claude-code|opencode> [--remove] [--dry-run]',
  'sdd export <claude-code|opencode|agent-skills> --out <new-directory>',
  '',
  'Starting or adopting a project? Run sdd init in its root, complete agents/PROJECT.md, then run sdd doctor.',
  'Upgrading an installed workflow? Review sdd update --dry-run before running sdd update.',
  '',
  'All commands accept --json. Paths are relative to the project root.',
  'Verification commands run with your account permissions. Use isolated test environments.',
  'Approval records user authorization; it does not grant tool permissions.',
].join('\n');

const OPTIONS = {
  'include-private': { type: 'boolean' },
  readable: { type: 'boolean' },
  staged: { type: 'boolean' },
  json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
  mode: { type: 'string' }, harness: { type: 'string' }, phase: { type: 'string' }, task: { type: 'string' },
  'max-bytes': { type: 'string' }, 'budget-mode': { type: 'string' }, final: { type: 'boolean' }, by: { type: 'string' },
  out: { type: 'string' }, scope: { type: 'string' }, evidence: { type: 'string' },
  note: { type: 'string' }, archive: { type: 'boolean' }, reason: { type: 'string' },
  'dry-run': { type: 'boolean' }, 'replace-managed': { type: 'boolean' }, remove: { type: 'boolean' },
  inspect: { type: 'boolean' }, record: { type: 'boolean' }, acknowledge: { type: 'boolean' },
  'context-id': { type: 'string', multiple: true }, 'reviewed-path': { type: 'string', multiple: true },
  handoff: { type: 'string' }, 'run-external': { type: 'boolean' },
  docs: { type: 'boolean' }, types: { type: 'string' }, summary: { type: 'boolean' },
  section: { type: 'string' }, dependents: { type: 'boolean' },
  name: { type: 'string' }, number: { type: 'string' }, permanent: { type: 'boolean' }, all: { type: 'boolean' },
};
const ALLOWED = {
  privacy: ['staged'],
  init: ['mode', 'harness', 'docs'], docs: ['types', 'dry-run'], new: ['mode'],
  context: ['phase', 'task', 'max-bytes', 'budget-mode', 'inspect', 'include-private', 'record', 'acknowledge', 'by', 'reason'],
  impact: ['section', 'dependents'],
  skills: ['dry-run'], check: ['phase', 'final'], approve: ['by'], evidence: ['out'], handoff: [],
  verify: ['scope', 'evidence', 'handoff', 'run-external', 'context-id', 'reviewed-path', 'by'],
  close: ['by', 'note', 'archive'], reopen: ['by', 'reason'], cancel: ['by', 'reason'],
  status: ['all'], doctor: ['summary'], update: ['dry-run', 'replace-managed'], migrate: ['dry-run', 'readable'],
  harness: ['remove', 'dry-run'], export: ['out'],
  revise: ['by', 'reason', 'dry-run'],
  rename: ['name', 'number', 'by', 'reason', 'dry-run'],
  archive: ['by', 'reason', 'dry-run'], restore: ['by', 'reason', 'name', 'dry-run'],
  remove: ['by', 'reason', 'permanent', 'dry-run'], reconcile: ['dry-run'],
};

async function main(argv = process.argv.slice(2), root = process.cwd()) {
  const { values, positionals } = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  if (values.version) { console.log(installation.VERSION); return 0; }
  const [command = 'help', first, second] = positionals;
  if (values.help || command === 'help') { console.log(HELP); return 0; }
  if (!ALLOWED[command]) throw new Error('Unknown command: ' + command + '\nRun sdd help');
  for (const key of Object.keys(values)) {
    if (key !== 'json' && !ALLOWED[command].includes(key)) throw new Error('--' + key + ' is not supported by ' + command);
  }
  if (command === 'context') {
    if (values.acknowledge && Object.keys(values).some(key => !['acknowledge', 'by', 'reason', 'json'].includes(key))) {
      throw new Error('--acknowledge only accepts --by, --reason and --json');
    }
    if (!values.acknowledge && (values.by !== undefined || values.reason !== undefined)) throw new Error('--by and --reason require --acknowledge');
    if (values.inspect && values.record) throw new Error('--inspect is read-only and cannot be combined with --record');
  }
  const maximum = command === 'skills' ? 3 : ['init', 'doctor', 'privacy', 'update', 'docs', 'reconcile'].includes(command) ? 1 : 2;
  if (positionals.length > maximum) throw new Error('Unexpected positional arguments');
  require('../lib/history').rejectPlaceholders(values.by, values.reason);
  const mutating = new Set(['init', 'docs', 'new', 'approve', 'revise', 'evidence', 'handoff', 'verify', 'close', 'reopen', 'cancel', 'update', 'migrate', 'harness', 'export', 'rename', 'archive', 'restore', 'remove', 'reconcile']);
  async function action() {
    switch (command) {
      case 'init': {
        if (values.mode && !project.MODES.includes(values.mode)) throw new Error('Mode must be light, standard or rigorous');
        if (values.harness && !adapters.NAMES.includes(values.harness)) throw new Error('Unsupported adapter');
        if (values.docs) require('../lib/documents').scaffold(root, { dryRun: true });
        const existed = io.exists(root, 'agents/config.yaml');
        const result = installation.install(root);
        if (values.mode && !existed) {
          const YAML = require('yaml');
          const cfg = project.config(root);
          cfg.mode = values.mode;
          io.write(root, 'agents/config.yaml', YAML.stringify(cfg));
        }
        if (values.harness) result.adapter = adapters.harness(root, values.harness);
        if (values.docs) result.documents = require('../lib/documents').scaffold(root);
        if (!existed) {
          result.next = 'Fill in agents/PROJECT.md with a short project map. Use agents/SETUP.md to configure any project rules and checks, then run sdd doctor.';
        } else if (!io.exists(root, 'agents/SETUP.md')) {
          result.next = 'Existing project configuration was preserved; no new setup is required. Run sdd doctor to check for maintenance needs.';
        } else {
          result.next = 'Existing project configuration was preserved. Run sdd doctor to check project setup.';
        }
        return result;
      }
      case 'docs': return require('../lib/documents').scaffold(root, { types: values.types, dryRun: values['dry-run'] });
      case 'new': return project.createSpec(root, first, values.mode);
      case 'context': {
        if (values.acknowledge) return require('../lib/context-sources').acknowledge(root, first, { by: values.by, reason: values.reason });
        return require('../lib/context').context(root, first, {
          phase: values.phase, task: values.task, maxBytes: values['max-bytes'] ? Number(values['max-bytes']) : undefined,
          budgetMode: values['budget-mode'], inspect: values.inspect, includePrivate: values['include-private'], record: values.record,
        });
      }
      case 'impact': {
        const { impact, formatImpact } = require('../lib/impact');
        const result = impact(root, first, { section: values.section, dependents: values.dependents });
        return values.json ? result : { content: formatImpact(result) };
      }
      case 'skills': {
        if (first === 'migrate') return installation.migrateSkills(root, { dryRun: values['dry-run'] });
        const catalog = project.skills(root);
        if (first === 'list') return catalog;
        if (first === 'show' && second) {
          const found = catalog.find(item => item.name === second);
          if (!found) throw new Error('Unknown skill: ' + second);
          return { ...found, content: io.read(root, found.path) };
        }
        throw new Error('Use sdd skills list, sdd skills show <name> or sdd skills migrate');
      }
      case 'check': {
        const result = validation.check(root, first, { phase: values.phase, final: values.final });
        return { valid: result.valid, errors: result.errors, warnings: result.warnings };
      }
      case 'approve': return validation.approve(root, first, values.by);
      case 'revise': return require('../lib/revisions').revise(root, first, { by: values.by, reason: values.reason, dryRun: values['dry-run'] });
      case 'evidence': return lifecycle.evidenceTemplate(root, first, values.out);
      case 'handoff': return require('../lib/handoff').template(root, first);
      case 'verify': return lifecycle.verify(root, first, {
        scope: values.scope, evidence: values.evidence, handoff: values.handoff, runExternal: values['run-external'],
        contextIds: values['context-id'], reviewedPaths: values['reviewed-path'], by: values.by,
      });
      case 'close': return lifecycle.close(root, first, { by: values.by, note: values.note, archive: values.archive });
      case 'rename':
      case 'archive':
      case 'restore':
      case 'remove': return require('../lib/management').manage(root, command, first, {
        name: values.name, number: values.number, by: values.by, reason: values.reason,
        permanent: values.permanent, dryRun: values['dry-run'],
      });
      case 'reconcile': return require('../lib/management').reconcile(root, { dryRun: values['dry-run'] });
      case 'reopen':
      case 'cancel': {
        if (!values.by?.trim() || !values.reason?.trim()) throw new Error('Provide --by and --reason');
        const spec = project.loadSpec(root, first);
        if (spec.legacy) throw new Error('Migrate the spec before changing its lifecycle');
        if (command === 'reopen') {
          if (!['closed', 'cancelled'].includes(spec.change.status)) throw new Error('Only closed/cancelled changes can be reopened');
          const target = 'agents/specs/' + require('node:path').posix.basename(spec.relative);
          if (spec.relative !== target) {
            if (io.exists(root, target)) throw new Error('Active spec destination exists');
            fs.renameSync(io.resolve(root, spec.relative), io.resolve(root, target));
            spec.relative = target;
          }
          const receipt = project.receiptFile(spec);
          if (io.exists(root, receipt)) {
            fs.mkdirSync(io.resolve(root, spec.relative + '/' + project.internal(spec, 'runs')), { recursive: true });
            fs.renameSync(io.resolve(root, receipt), io.resolve(root, spec.relative + '/' + project.internal(spec, 'runs/reopened-' + Date.now() + '.json')));
          }
          spec.change.status = 'implementing';
          spec.change.reopened = { by: values.by, reason: values.reason, at: new Date().toISOString() };
        } else {
          if (spec.change.status === 'closed') throw new Error('Reopen a closed change before cancelling it');
          spec.change.status = 'cancelled';
          spec.change.cancellation = { by: values.by, reason: values.reason, at: new Date().toISOString() };
        }
        require('../lib/history').record(root, spec, command, { by: values.by, reason: values.reason, status: spec.change.status });
        project.writeChange(root, spec);
        return { id: spec.id, status: spec.change.status };
      }
      case 'status': {
        const options = { includeTrash: values.all || Boolean(first) };
        const records = require('../lib/catalog').registry(root).records;
        if (first && records[first] && (!records[first].path || !io.exists(root, records[first].path))) {
          const existing = project.specDirectories(root).some(spec => spec.id === first);
          if (!existing) return [{ id: first, ...records[first], retained: true, historical_only: true }];
        }
        const items = first ? [project.locate(root, first, options)] : project.specDirectories(root, options).filter(item => values.all || item.location === 'active');
        const result = items.map(item => {
          try {
            const spec = project.loadSpec(root, item.id, options);
            const approved = !spec.legacy && project.approvalValid(root, spec);
            return { id: spec.id, name: item.name, location: item.location, path: spec.relative, status: spec.legacy ? 'legacy' : spec.change.status,
              approval: spec.legacy ? 'legacy' : approved ? 'current' : 'missing-or-stale',
              closure: spec.change?.closure || null,
              ...(first && require('../lib/progress').next(root, spec, approved)) };
          } catch (error) {
            return { id: item.id, name: item.name, path: item.relative, status: 'invalid', error: error.message };
          }
        });
        if (!first && values.all) for (const [id, record] of Object.entries(records)) {
          if (!result.some(item => item.id === id)) result.push({ id, ...record, retained: true, historical_only: true });
        }
        return result;
      }
      case 'doctor': {
        const onProgress = !values.json && process.stderr.isTTY
          ? message => fs.writeSync(process.stderr.fd, 'SDD doctor: ' + message + '\n')
          : undefined;
        return installation.doctor(root, { onProgress, summary: values.summary });
      }
      case 'privacy': return require('../lib/privacy').scan(root, { staged: values.staged });
      case 'update': {
        const result = installation.install(root, { update: true, dryRun: values['dry-run'], replaceManaged: values['replace-managed'] });
        if (!result.dry_run) result.next = 'Refresh any installed adapter with sdd harness <name>, run sdd doctor, then use sdd status ID to resume an active change.';
        return result;
      }
      case 'migrate': return installation.migrate(root, first, { dryRun: values['dry-run'], readable: values.readable });
      case 'harness': return adapters.harness(root, first, { remove: values.remove, dryRun: values['dry-run'] });
      case 'export': return adapters.exportBundle(root, first, values.out);
    }
  }
  if (command === 'init' || command === 'update') installation.refuseForeignConfig(root); // before the lock creates files
  const writes = mutating.has(command) || (command === 'skills' && first === 'migrate') ||
    (command === 'context' && (values.record || values.acknowledge));
  const privacy = require('../lib/privacy');
  const observed = await privacy.collect(root, () => writes && !values['dry-run'] ? io.locked(root, action) : action());
  const result = privacy.sanitize(observed.result);
  if (observed.warnings.length) {
    const warnings = privacy.sanitize(observed.warnings);
    if (result && !Array.isArray(result) && typeof result === 'object') result.privacy_warnings = warnings;
    console.error('SDD privacy warnings (local work continued): ' + JSON.stringify(warnings));
  }
  if (command === 'context' && values.json && Array.isArray(result.entries)) {
    result.entries = result.entries.map(({ content, ...entry }) => ({ ...entry, bytes: Buffer.byteLength(content) }));
  }
  if (!values.json && typeof result.content === 'string') {
    if (result.context_id) console.error('SDD context ID: ' + result.context_id);
    console.log(result.content);
  } else console.log(JSON.stringify(result, null, 2));
  if (result.valid === false || result.verdict === 'failed' || result.conflicts?.length) return 1;
  if (result.verdict === 'partial') return 2;
  return 0;
}

if (require.main === module) {
  main().then(code => { process.exitCode = code; }).catch(error => {
    error.message = require('../lib/privacy').redact(error.message);
    if (process.argv.includes('--json')) console.log(JSON.stringify(require('../lib/privacy').sanitize({ error: error.message, ...(error.code && { code: error.code }), ...(error.diagnostics && { diagnostics: error.diagnostics }) })));
    else console.error('SDD: ' + error.message);
    process.exitCode = 1;
  });
}
module.exports = { main, HELP };
