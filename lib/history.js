'use strict';

const crypto = require('node:crypto');
const io = require('./io');

function isPlaceholder(value, labels) {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  const bracketed = /^<([^<>]+)>$/.exec(text);
  return labels.includes(bracketed ? bracketed[1].trim().toUpperCase() : text);
}

function isActorPlaceholder(by) {
  return isPlaceholder(by, ['NAME', 'USER', 'NOME']);
}

function rejectPlaceholders(by, reason) {
  if (isActorPlaceholder(by)) {
    throw new Error('Replace the placeholder in --by with the actual name or identifier of the responsible person');
  }
  if (isPlaceholder(reason, ['REASON', 'TEXT', 'MOTIVO', 'TEXTO'])) {
    throw new Error('Replace the placeholder in --reason with the actual reason');
  }
}

function record(root, spec, type, payload) {
  require('./privacy').local(root, payload, spec.relative + '/history');
  if (!/^[a-z-]+$/.test(type)) throw new Error('Invalid history event type');
  const at = new Date().toISOString();
  const file = require('./project').internal(spec, 'history/' + type + '-' + crypto.randomUUID() + '.json');
  io.writeJson(root, spec.relative + '/' + file, {
    schema_version: 2, id: spec.id, type, at, ...payload,
  }, { exclusive: true });
  return { path: file, at };
}

module.exports = { record, isActorPlaceholder, rejectPlaceholders };
