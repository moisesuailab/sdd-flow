'use strict';

const fs = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');
const { AsyncLocalStorage } = require('node:async_hooks');
const io = require('./io');
const localWarnings = new AsyncLocalStorage();
const PRIVATE_ROOT = 'agents/.sdd/private';
const BATCH_BYTES = 8 * 1024 * 1024;
const normalized = file => path.posix.normalize(file).replace(/\/+$/, '');

const PATTERNS = [
  ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g],
  ['provider-token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-(?:proj-|ant-api\d+-)?[A-Za-z0-9_-]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16})\b/g],
  ['provider-token', /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g],
  ['authorization-token', /\b(?:Proxy-)?Authorization["']?\s*[:=]\s*["']?(?:Bearer|Basic)[ \t]+[A-Za-z0-9._~+/=-]{4,}/gi],
  ['registry-token', /_authToken\s*=\s*([^\s"']+)/gi],
  ['cookie-header', /\b(?:Cookie|Set-Cookie)["']?[ \t]*:[ \t]*([^\r\n]+)/gi],
  ['url-credentials', /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/gi],
  ['jwt', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g],
];
const sensitiveKey = key => /^[a-z0-9_-]+$/i.test(key) && /(?:^|[_-])(?:password|passwd|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|private[_-]?key|secret|token)$/i.test(key);
const headerKey = key => /^(?:(?:proxy-)?authorization|(?:set-)?cookie|_authToken)$/i.test(key);
const fieldText = (key, value) => sensitiveKey(key) || /^_authToken$/i.test(key) ? key + '=' + value : headerKey(key) ? key + ': ' + value : value;
const placeholder = value => /^(?:\[REDACTED\]|<[^>]+>|\$\{|\$[A-Za-z_]|%[A-Za-z_][A-Za-z0-9_]*%|process\.env\.|os\.environ|env:)/i.test(value) || /^(?:example|dummy|placeholder|changeme|not[-_]set|undefined|null|true|false|string|number|boolean)$/i.test(value);
const ASSIGNMENT = /(?<![a-z0-9_-])([a-z0-9_-]+)["']?[ \t]*([:=])[ \t]*/gi;
const BARE_END = /[\s"'`,;}\]]/;
const REQUIREMENT_PROSE = /^(?:(?:must|should|shall|deve|dever[aá]|precisa)\s+[\p{L}]+\b|(?:expires?|expira)\s+(?:after|in|ap[oó]s|em)\b|(?:stored|obtained|provided)\s+(?:in|from|by)\b|(?:definid[oa]|armazenad[oa])\s+(?:em|no|na|por)\b|(?:minimum|maximum)\s+(?:length|size)\b)/iu;
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ROOT_ARTIFACTS = ['AGENTS.md', 'CLAUDE.md', 'QUICKSTART.md', 'README.md', 'README.pt-BR.md'];
const workflowPath = file => ROOT_ARTIFACTS.includes(file) || /^(?:agents|docs|\.claude|\.opencode)\//.test(file);
const skillPath = file => file === 'agents/skills' || file.startsWith('agents/skills/');
const SUBMODULE_DIRS = ['agents/skills', 'docs'];
const submodulePath = file => SUBMODULE_DIRS.some(dir => file === dir || file.startsWith(dir + '/'));
const indexedConfig = file => ['.gitmodules', '.npmrc'].includes(path.posix.basename(file));
const INCOMPLETE_AUDITS = {
  'uninspected-skill': 'UNSUPPORTED_GIT_SKILL',
  'uninspected-submodule': 'UNSUPPORTED_GIT_SUBMODULE',
  'uninspected-artifact': 'UNINSPECTED_GIT_ARTIFACT',
};

function environmentSecrets() {
  return Object.entries(process.env).filter(([key, value]) => /TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|PRIVATE_KEY|CREDENTIAL|DATABASE_URL/i.test(key) && value.length >= 8)
    .map(([, value]) => value).sort((a, b) => b.length - a.length);
}

function matches(text) {
  const found = [];
  for (const [kind, pattern] of PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      if (kind === 'registry-token' && placeholder(match[1])) continue;
      if (kind === 'cookie-header') {
        const parts = /^set-cookie/i.test(match[0]) ? match[1].split(';', 1) : match[1].split(';');
        if (!parts.some(part => {
          const pair = part.trim().replace(/^["']/, '').match(/^[!#$%&'*+.^_`|~a-z0-9-]+\s*=\s*(.+)$/i);
          return pair && !placeholder(pair[1].replace(/["']$/, ''));
        })) continue;
      }
      found.push({ kind, start: match.index, end: match.index + match[0].length });
    }
  }
  ASSIGNMENT.lastIndex = 0;
  let assignment;
  while ((assignment = ASSIGNMENT.exec(text)) !== null) {
    const match = assignment;
    if (!sensitiveKey(match[1])) continue;
    let cursor = match.index + match[0].length;
    const quote = text[cursor] === '"' || text[cursor] === "'" ? text[cursor++] : null;
    const start = cursor;
    while (cursor < text.length && text[cursor] !== '\n' && text[cursor] !== '\r') {
      if (quote ? text[cursor] === quote : BARE_END.test(text[cursor])) break;
      if (quote && text[cursor] === '\\' && cursor + 1 < text.length) cursor++;
      cursor++;
    }
    const value = text.slice(start, cursor);
    const end = cursor + (quote && text[cursor] === quote ? 1 : 0);
    ASSIGNMENT.lastIndex = end;
    if (value.length < 4 || placeholder(value)) continue;
    if (!quote && match[2] === ':' && REQUIREMENT_PROSE.test(text.slice(start, start + 160).split(/\r?\n/, 1)[0])) continue;
    found.push({ kind: 'credential-assignment', start: match.index, end });
  }
  for (const value of environmentSecrets()) for (const match of text.matchAll(new RegExp(escape(value), 'g'))) {
    found.push({ kind: 'environment-secret', start: match.index, end: match.index + value.length });
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  let cursor = 0;
  let line = 1;
  for (const match of found) {
    while (cursor < match.start) if (text.charCodeAt(cursor++) === 10) line++;
    match.line = line;
  }
  return found;
}

function redact(value) {
  const text = String(value);
  const ranges = matches(text);
  let result = '';
  let end = 0;
  for (const range of ranges) {
    if (range.end <= end) continue;
    if (range.start > end) result += text.slice(end, range.start);
    result += '[REDACTED]';
    end = range.end;
  }
  return result + text.slice(end);
}

function sanitize(value) {
  if (typeof value === 'string') return redact(value);
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [redact(key),
    typeof item === 'string' && ((sensitiveKey(key) && item.length >= 4 && !placeholder(item)) || (headerKey(key) && matches(fieldText(key, item)).length)) ? '[REDACTED]' : sanitize(item)]));
  return value;
}

function inspect(value) {
  const findings = [];
  const visit = (item, key = '') => {
    if (typeof item === 'string') findings.push(...matches(fieldText(key, item)));
    else if (item && typeof item === 'object') for (const [name, child] of Object.entries(item)) visit(child, name);
  };
  visit(value);
  return findings;
}

function assertSafe(value) {
  const findings = inspect(value);
  if (findings.length) {
    const error = new Error('Potential credential in workflow artifact (' + [...new Set(findings.map(x => x.kind))].join(', ') + '). Use environment references or synthetic placeholders; no sensitive value is shown.');
    error.code = 'SENSITIVE_ARTIFACT';
    throw error;
  }
}

function local(root, value, file = 'local workflow operation') {
  const findings = inspect(value);
  if (!findings.length) return [];
  let mode = 'warn';
  if (io.exists(root, 'agents/config.yaml')) {
    try { mode = require('./markdown').parseYaml(io.read(root, 'agents/config.yaml')).privacy?.local_mode || mode; }
    catch { /* Allow local setup/config repair; normal command validation still reports invalid configuration. */ }
  }
  if (mode === 'strict') assertSafe(value);
  const warnings = [...new Set(findings.map(item => item.kind))].map(kind => ({
    path: redact(file), kind, message: 'Potential credential; local work continued without changing the source. Review before sharing; use private material or environment references.',
  }));
  const scope = localWarnings.getStore();
  if (scope?.root === root) for (const warning of warnings) scope.warnings.set(warning.path + ':' + warning.kind, warning);
  return warnings;
}

async function collect(root, action) {
  const scope = { root, warnings: new Map() };
  const result = await localWarnings.run(scope, action);
  return { result, warnings: [...scope.warnings.values()] };
}

function sensitivePath(file, extra = []) {
  file = normalized(file);
  const name = path.posix.basename(file).toLowerCase();
  return extra.some(value => { const prefix = normalized(value); return file === prefix || file.startsWith(prefix + '/'); }) || /^\.env(?:\.|$)/.test(name) && !/^\.env\.(?:example|sample|template)$/.test(name) ||
    /\.(?:pem|key|p12|pfx|keystore)$/.test(name) || ['.netrc', '.pypirc', '.git-credentials'].includes(name) || /^(?:credentials|secrets?)(?:\.|$)/.test(name) || /(?:^|\/)(?:\.ssh|\.aws|\.gnupg)(?:\/|$)/.test(file);
}

function confidentialPath(file, root, paths) {
  file = normalized(file);
  const extra = paths ?? (root ? require('./project').config(root).privacy?.sensitive_paths || [] : []);
  return file === PRIVATE_ROOT || file.startsWith(PRIVATE_ROOT + '/') || extra.some(value => { const prefix = normalized(value); return file === prefix || file.startsWith(prefix + '/'); });
}

function privatePath(file) {
  file = normalized(file);
  const sharedInventory = /^agents\/\.sdd\/(?:(?:registry|installed|adapters)\.json|\.gitignore)$/.test(file);
  return /(?:^|\/)\.sdd\//.test(file) && !sharedInventory || /^agents\/(?:specs|archive)\/[^/]+\/(?:runs|history)\//.test(file) ||
    /^agents\/(?:specs|archive)\/[^/]+\/(?:verification|EVIDENCE[^/]*|HANDOFF[^/]*)\.json$/.test(file);
}

function assertReference(file, root) {
  file = normalized(file);
  const central = file.startsWith(PRIVATE_ROOT + '/');
  if (sensitivePath(file) || privatePath(file) && !central) throw new Error('Private credential/runtime files cannot be selected as context sources. Use environment references; confidential documents belong in the private area.');
}

function assertSharedSource(file, root) {
  if (sensitivePath(file) || privatePath(file) || confidentialPath(file, root)) throw new Error('Private material cannot be exported for sharing: ' + redact(file));
}

function guardWrite(file, content, root) {
  file = normalized(file);
  if (!workflowPath(file) || privatePath(file)) return;
  if (!root) { assertSafe(file); assertSafe(content); return; }
  local(root, file, file);
  local(root, content, file);
}

function ensureIgnored(root, file) {
  file = normalized(file);
  if (/^agents\/\.sdd\/(?:backups|trash|private|lock)(?:\/|$)/.test(file)) {
    const target = io.resolve(root, 'agents/.sdd/.gitignore');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const previous = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
    const missing = ['/backups/', '/trash/', '/private/', '/lock'].filter(pattern => !previous.split(/\r?\n/).includes(pattern));
    if (missing.length) fs.writeFileSync(target, previous + (previous && !previous.endsWith('\n') ? '\n' : '') + missing.join('\n') + '\n');
    return;
  }
  const match = file.match(/^(agents\/(?:specs|archive)\/[^/]+)\/(.+)$/);
  if (!match || !privatePath(file)) return;
  const folder = match[1];
  const ignore = io.resolve(root, folder + '/.gitignore');
  const previous = fs.existsSync(ignore) ? fs.readFileSync(ignore, 'utf8') : '';
  const patterns = ['/.sdd/', '/history/', '/runs/', '/verification.json', '/EVIDENCE*.json', '/HANDOFF*.json'];
  const missing = patterns.filter(pattern => !previous.split(/\r?\n/).includes(pattern));
  if (missing.length) fs.writeFileSync(ignore, previous + (previous && !previous.endsWith('\n') ? '\n' : '') + missing.join('\n') + '\n');
}

function findWorktree(runGit) {
  // Hooks can export GIT_DIR from the worktree root, then run SDD in a subdirectory.
  // Discover the root from the checkout and keep the hook's environment for index reads.
  const worktreeVariables = ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE'];
  const variables = Object.keys(process.env).filter(name => worktreeVariables.includes(name.toUpperCase()));
  const args = ['rev-parse', '--show-toplevel'];
  if (variables.length) {
    const env = { ...process.env };
    for (const name of variables) delete env[name];
    const discovered = runGit(args, undefined, { env });
    if (discovered.status === 0) return discovered.stdout.replace(/\r?\n$/, '');
    if (discovered.error?.code === 'ENOENT') return null;
  }
  const discovered = runGit(args);
  return discovered.status === 0 ? discovered.stdout.replace(/\r?\n$/, '') : null;
}

function indexedSubmodulePointers(git, pathspecs) {
  const index = git(['ls-files', '--stage', '-z', '--', ...pathspecs]);
  if (index.status !== 0) throw new Error('Cannot inspect submodule entries in the Git index');
  const pointers = new Map();
  for (const row of index.stdout.split('\0')) {
    const entry = /^160000 ([0-9a-f]{40}|[0-9a-f]{64}) ([0-3])\t(.+)$/s.exec(row);
    if (entry) pointers.set(entry[3], entry[2] === '0' ? entry[1] : null);
  }
  return pointers;
}

function* submoduleRepositories(root, file, git) {
  yield git; // The parent may already have the objects, even without a submodule checkout.
  let folder;
  try {
    folder = io.resolve(root, file);
    const metadata = fs.lstatSync(path.join(folder, '.git'), { throwIfNoEntry: false });
    if (!metadata?.isFile() && !metadata?.isDirectory()) return;
  } catch { return; } // The checkout may be absent or unsafe to traverse.

  // A hook can supply the parent repository's index and object directories in its environment.
  const variables = git(['rev-parse', '--local-env-vars']);
  if (variables.status !== 0) return;
  const local = new Set(variables.stdout.toUpperCase().trim().split(/\s+/));
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !local.has(name.toUpperCase())));
  yield (args, limit, options) => git(['--git-dir=.git', ...args], limit, { cwd: folder, env, ...options });
}

// One Git process per file made the scan take seconds on ordinary projects: read objects in batches.
// Anything a batch does not return is still read one by one by the caller, so findings do not change.
function batchedBlobs(git, specs) {
  const batches = new Map();
  const asked = specs.filter(spec => !/[\r\n]/.test(spec)); // Batch input is line based and drops a trailing CR.
  const sizes = asked.length ? git(['cat-file', '--batch-check'], BATCH_BYTES, { input: asked.join('\n') + '\n' }) : null;
  if (sizes?.status === 0) {
    let batch;
    let bytes = 0;
    sizes.stdout.split('\n').forEach((line, index) => {
      const found = /^([0-9a-f]+) blob (\d+)$/.exec(line);
      if (!found || Number(found[2]) > BATCH_BYTES) return;
      if (!batch || bytes + Number(found[2]) > BATCH_BYTES) [batch, bytes] = [[], 0];
      batch.push([asked[index], found[1]]);
      bytes += Number(found[2]);
      batches.set(asked[index], batch);
    });
  }
  let loaded;
  let contents;
  return spec => {
    const batch = batches.get(spec);
    if (!batch) return undefined;
    if (batch !== loaded) [loaded, contents] = [batch, readBatch(git, batch)];
    return contents.get(spec);
  };
}

function readBatch(git, batch) {
  const contents = new Map();
  const { status, stdout } = git(['cat-file', '--batch'], BATCH_BYTES + batch.length * 128,
    { input: Buffer.from(batch.map(([, object]) => object + '\n').join('')), encoding: 'buffer' });
  for (let at = 0, index = 0; status === 0 && index < batch.length; index++) {
    const end = stdout.indexOf(10, at);
    const found = / blob (\d+)$/.exec(stdout.toString('latin1', at, end));
    if (!found) break;
    contents.set(batch[index][0], stdout.toString('utf8', end + 1, end + 1 + Number(found[1])));
    at = end + 2 + Number(found[1]);
  }
  return contents;
}

function uninspectedSubmodule(file, reason) {
  const relative = redact(file);
  const skill = skillPath(file);
  return { path: relative, line: 0, kind: skill ? 'uninspected-skill' : 'uninspected-submodule',
    message: relative + ': Cannot inspect this ' + (skill ? 'skill' : 'submodule') + ' in the Git index: ' + reason };
}

function isUninspected(finding) {
  return Object.hasOwn(INCOMPLETE_AUDITS, finding.kind);
}

function scanSubmoduleCommit(root, folder, commit, git, inspect) {
  if (!commit) return [uninspectedSubmodule(folder, 'the submodule entry is unmerged.')];
  const findings = [];
  // Both repositories read the same commit; retry only entries we could not inspect.
  const inspected = new Set();
  for (const repository of submoduleRepositories(root, folder, git)) {
    const objectType = repository(['cat-file', '-t', commit]);
    if (objectType.status !== 0 || objectType.stdout.trim() !== 'commit') continue;
    const tree = repository(['ls-tree', '--full-tree', '-r', '-z', commit]);
    if (tree.status !== 0) continue;

    const rows = tree.stdout.split('\0').filter(Boolean);
    const batched = batchedBlobs(repository, rows.flatMap(row => /^[0-7]{6} blob ([0-9a-f]+)\t/.exec(row)?.[1] ?? []));
    let allEntriesHandled = true;
    for (const row of rows) {
      const entry = /^[0-7]{6} (blob|commit) ([0-9a-f]{40}|[0-9a-f]{64})\t(.+)$/s.exec(row);
      if (!entry) {
        allEntriesHandled = false;
        continue;
      }
      const [, type, object, name] = entry;
      const file = folder + '/' + name;
      if (inspected.has(file)) continue;
      if (type === 'commit') findings.push(uninspectedSubmodule(file, 'nested submodule pointers are not inspected.'));
      else if (!inspect(file, findings, () => {
        const content = batched(object);
        if (content !== undefined) return content;
        const blob = repository(['cat-file', 'blob', object], io.MAX_REFERENCE_READ);
        return blob.status === 0 ? blob.stdout : null;
      })) {
        allEntriesHandled = false;
        continue;
      }
      inspected.add(file);
    }
    if (allEntriesHandled) return findings;
  }
  findings.push(uninspectedSubmodule(folder, 'could not read the recorded submodule commit ' + commit +
    ' and its files locally. Check the objects and file sizes in the project or initialized submodule checkout, then rerun sdd privacy.'));
  return findings;
}

function scan(root, { staged = false, gitTimeout } = {}) {
  const extra = io.exists(root, 'agents/config.yaml') ? require('./project').config(root).privacy?.sensitive_paths || [] : [];
  function runGit(args, maxBuffer = 8 * 1024 * 1024, { cwd = root, env = process.env, input, encoding = 'utf8' } = {}) {
    const result = childProcess.spawnSync('git', ['-c', 'core.fsmonitor=false', ...args], {
      cwd, encoding, input, maxBuffer,
      env: { ...env, GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '', GIT_OPTIONAL_LOCKS: '0',
        GIT_LITERAL_PATHSPECS: '0' },
      ...(gitTimeout && { timeout: gitTimeout, killSignal: 'SIGKILL' }),
    });
    if (result.error?.code === 'ETIMEDOUT') throw new Error('Git timed out during privacy inspection; check repository access and try again');
    return result;
  }
  const repository = findWorktree(runGit);
  const indexed = repository !== null;
  const git = (args, limit, options) => runGit(args, limit, { cwd: repository, ...options });
  let projectPrefix = '';
  let foldCase = false;
  const fold = value => foldCase ? value.toLowerCase() : value;
  const inProject = name => fold(name).startsWith(fold(projectPrefix));
  const pathspec = item => ':(top,literal' + (foldCase ? ',icase' : '') + ')' + item;
  let files;
  if (indexed) {
    // native expands Windows short (8.3) names; Git already reports the long form.
    const prefix = path.relative(fs.realpathSync.native(repository), fs.realpathSync.native(root)).split(path.sep).join('/');
    if (prefix === '..' || prefix.startsWith('../') || path.posix.isAbsolute(prefix) || /^[a-z]:/i.test(prefix)) {
      throw new Error('Cannot inspect the Git index outside its worktree');
    }
    projectPrefix = prefix ? prefix + '/' : '';
    // A checkout that ignores case can keep another spelling of the project folder in the index.
    foldCase = prefix !== '' && git(['config', '--bool', 'core.ignorecase']).stdout.trim() === 'true';
    const args = staged
      ? ['diff', '--cached', '--no-relative', '--ignore-submodules=dirty', '--no-renames', '--no-ext-diff', '--no-textconv', '--name-only', '--diff-filter=AMTU', '-z']
      : ['ls-files', '-z', ...(prefix ? ['--', pathspec(prefix), pathspec('.gitmodules')] : [])];
    const listed = git(args);
    if (listed.status !== 0) throw new Error('Cannot list workflow artifacts in the Git index');
    files = [...new Set(listed.stdout.split('\0').filter(Boolean))];
  } else {
    if (staged) throw new Error('Staged privacy inspection requires an available Git repository');
    const skip = (file, entry) => (entry.isDirectory() && file.includes('/.sdd')) || (submodulePath(file) && io.isGitMetadata(entry));
    files = [...[...ROOT_ARTIFACTS, '.gitmodules'].filter(file => io.exists(root, file)),
      ...['agents', 'docs'].flatMap(folder => io.walk(root, folder, skip))];
  }
  const findings = [];
  function flagPath(file, output) {
    const privateFile = privatePath(file);
    if (!privateFile && !sensitivePath(file, extra)) return false;
    if (indexed || !privateFile) output.push({ path: redact(file), line: 0, kind: indexed ? 'private-file-in-index' : 'sensitive-path' });
    return true;
  }
  function inspectFile(file, output, read) {
    if (flagPath(file, output)) return true;
    const content = read();
    if (content === null) return false;
    const detected = matches(content);
    if (detected.length) {
      const relative = redact(file);
      for (const { line, kind } of detected) output.push({ path: relative, line, kind });
    }
    return true;
  }
  const pointers = indexed && files.some(name => inProject(name) && submodulePath(name.slice(projectPrefix.length)))
    ? indexedSubmodulePointers(git, SUBMODULE_DIRS.map(folder => pathspec(projectPrefix + folder)))
    : new Map();
  const checkRepositoryNames = staged && projectPrefix !== '';
  const readable = name => {
    const inside = inProject(name);
    const file = inside ? name.slice(projectPrefix.length) : path.posix.relative(projectPrefix, name);
    return (indexedConfig(name) || inside && (workflowPath(file) || submodulePath(file))) &&
      !pointers.has(name) && !privatePath(file) && !sensitivePath(file, extra);
  };
  const batched = batchedBlobs(git, indexed ? files.filter(readable).map(name => ':0:' + name) : []);
  for (const name of files) {
    const inside = inProject(name);
    const config = indexedConfig(name);
    // Classify before rebasing paths for display, which can hide a sensitive ancestor such as .aws.
    const repositorySensitive = checkRepositoryNames && sensitivePath(name);
    if (!inside && !config && !repositorySensitive) continue;
    const file = inside ? name.slice(projectPrefix.length) : path.posix.relative(projectPrefix, name);
    if (repositorySensitive) {
      findings.push({ path: redact(file), line: 0, kind: 'private-file-in-index' });
      continue;
    }
    if (inside && !workflowPath(file) && !submodulePath(file) && !config && !sensitivePath(file, extra)) continue;
    if (pointers.has(name)) {
      if (!flagPath(file, findings)) {
        for (const finding of scanSubmoduleCommit(root, file, pointers.get(name), git, inspectFile)) findings.push(finding);
      }
      continue;
    }
    const complete = inspectFile(file, findings, () => {
      if (!indexed) return io.read(root, file, io.MAX_REFERENCE_READ);
      const content = batched(':0:' + name);
      if (content !== undefined) return content;
      const result = git(['cat-file', 'blob', ':./' + name], io.MAX_REFERENCE_READ);
      return result.status === 0 ? result.stdout : null;
    });
    if (!complete) {
      const relative = redact(file);
      findings.push({ path: relative, line: 0, kind: 'uninspected-artifact',
        message: relative + ': Cannot inspect this artifact in the Git index; review its size and Git state.' });
    }
  }
  const uninspected = findings.find(isUninspected);
  return { valid: findings.length === 0, indexed, staged, findings,
    ...(uninspected && { code: INCOMPLETE_AUDITS[uninspected.kind], error: uninspected.message }),
    limitations: indexed
      ? 'Heuristic index scan; excludes unstaged changes and untracked files. Review the staged diff. Ignore rules do not untrack files.'
      : 'Heuristic local scan; it may miss sensitive data.' };
}

module.exports = { PRIVATE_ROOT, matches, redact, sanitize, assertSafe, local, collect, sensitivePath, confidentialPath, privatePath, assertReference, assertSharedSource, guardWrite, ensureIgnored, isUninspected, scan };
