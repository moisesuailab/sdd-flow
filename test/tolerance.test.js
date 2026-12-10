'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const md = require('../lib/markdown');

const header = '---\nschema_version: 2\nartifact: tasks\nid: 001-example\nformat: markdown\n---\n\n# Plan\n\n## Tasks\n\n';
const one = (marker, line) => md.parseMarkdown(header + '- [' + marker + '] **T01** — Work\n' + line + '\n').data.tasks[0];

test('state line tolerates one trailing period and trailing spaces, nothing else', () => {
  for (const value of ['in progress.', 'In Progress ', 'em andamento.', 'Em andamento. ']) {
    assert.equal(one(' ', '  - Status: ' + value).status, 'in_progress', value);
  }
  assert.equal(one(' ', '  - Situação: verificação externa pendente.').status, 'deferred');
  for (const value of ['in progress..', 'in progress, blocked', 'blocked: tests cannot run', 'done', '']) {
    assert.throws(() => one(' ', '  - Status: ' + value), /only qualifies/, JSON.stringify(value));
  }
  for (const marker of ['x', '-']) assert.throws(() => one(marker, '  - Status: in progress.'), /only qualifies/);
});

test('singular Nota/Note read as notes and normalize to the canonical label', () => {
  for (const label of ['Nota', 'Note', 'nota', 'NOTE']) {
    const parsed = md.parseMarkdown(header + '- [ ] **T01** — Work\n  - ' + label + ': Next step.\n');
    assert.equal(parsed.data.tasks[0].notes, 'Next step.');
    assert.match(md.markdown(parsed.data, parsed.body), /  - Notes: Next step\./);
  }
  assert.throws(() => md.parseMarkdown(header + '- [ ] **T01** — Work\n  - Nota: a\n  - Notas: b\n'), /duplicate/);
  assert.throws(() => md.parseMarkdown(header + '- [ ] **T01** — Work\n  - Notar: a\n'), /unknown/);
});

test('the status error names the task, the offending text and the accepted values', () => {
  assert.throws(() => md.parseMarkdown(header + '- [ ] **T07** — Work\n  - Status: blocked, no tests\n'),
    /T07.*"blocked, no tests".*em andamento.*verificação externa pendente.*Notes/);
});
