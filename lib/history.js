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

// Roles and tool labels that local models passed as the authorizer. Applied only when recording, so old records stay valid.
const GENERIC_ACTOR = /^(?:(?:the )?(?:user|usuario)\b.*|me|human|agent|agente|ai agent|assistant|assistente|system|sistema|automated|automatico|revisor|revisora|chatgpt|(?:gemma|llama|gpt|claude|gemini|mistral|qwen) ?(?:local|\d).*)$/;

function requireNamedActor(by) {
  const text = by.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[-_\s]+/g, ' ');
  if (GENERIC_ACTOR.test(text)) {
    throw new Error('Nothing recorded: --by "' + by.trim() + '" does not name a person. Ask the user for authorization and the name to record, then wait. Do not make one up or take it from paths or accounts.');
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

module.exports = { record, isActorPlaceholder, rejectPlaceholders, requireNamedActor };
