'use strict';

function validation(receipt, spec, pt) {
  const states = pt ? { passed: 'atendido', failed: 'falhou', partial: 'parcial', limited: 'verificação externa pendente', deferred: 'adiado', not_run: 'não executado', blocked: 'bloqueado', not_applicable: 'não aplicável' } : {};
  const state = value => states[value] || value;
  const methods = pt ? { automated: 'automatizado', manual: 'manual', inspection: 'inspeção' } : {};
  const count = result => receipt.criteria.filter(item => item.result === result).length;
  const criterionState = item => {
    if (!item.pending_tasks) return state(item.result);
    const detail = item.pending_tasks.join(', ') || (pt ? 'sem tarefa vinculada' : 'no linked task');
    return (pt ? 'pendente' : 'pending') + ' (' + detail + ')';
  };
  const waiting = receipt.criteria.filter(item => item.pending_tasks?.length)
    .map(item => item.id + ' (' + item.pending_tasks.join(', ') + ')');
  return [
    (pt ? '# Validação — ' : '# Validation — ') + spec.id, '',
    // Behaviour-tested wording: without it, local models report a saved success as current after the code changed.
    (pt ? '> Registro de uma execução passada, não o estado atual. Antes de dizer que está validada, rode `sdd status '
      : '> Record of a past run, not the current state. Before saying it is validated, run `sdd status ') + spec.id + '`.', '',
    (pt ? '**Situação:** ' : '**Status:** ') + state(receipt.verdict) + '.',
    (pt ? '**Aceitação integral verificada:** ' : '**Acceptance fully verified:** ') + (receipt.acceptance_verified ? pt ? 'sim' : 'yes' : pt ? 'não' : 'no') + '.', '',
    (pt ? 'Critérios: ' : 'Criteria: ') + count('passed') + (pt ? ' atendidos; ' : ' passed; ') + count('failed') + (pt ? ' com falha; ' : ' failed; ') + (receipt.criteria.length - count('passed') - count('failed')) + (pt ? ' pendentes ou não aplicáveis.' : ' pending or not applicable.'), '',
    ...(waiting.length ? [(pt ? 'Aguardam tarefa: ' : 'Waiting on tasks: ') + waiting.join('; ') + '.', ''] : []),
    pt ? '## Critérios de aceitação' : '## Acceptance criteria', '',
    pt ? '| Critério | Método | Resultado |' : '| Criterion | Method | Result |', '|---|---|---|',
    ...receipt.criteria.map(item => '| ' + item.id + ' | ' + (methods[item.method] || item.method) + ' | ' + criterionState(item) + ' |'), '',
    pt ? '## Verificações executadas' : '## Executed checks', '',
    ...receipt.checks.map(item => '- ' + item.name + ': ' + state(item.result) + (item.executed ? (pt ? '; saída ' : '; exit ') + item.exit_code : pt ? '; não executado' : '; not executed') + '.'), '',
    ...(receipt.pending_verification.length ? [pt ? '## Próximos passos' : '## Next steps', '',
      pt ? 'Consulte [USER_TESTS.md](USER_TESTS.md) para os passos, responsáveis e pré-requisitos pendentes. Implementação local não equivale à conclusão da aceitação.'
        : 'See [USER_TESTS.md](USER_TESTS.md) for pending steps, owners and prerequisites. Local implementation does not mean acceptance is complete.', ''] : []),
    ...receipt.warnings.map(item => '- ' + item), '',
    pt ? '## Registro técnico local' : '## Local technical record', '',
    '`' + (spec.change.storage === 'private' ? '.sdd/' : '') + 'runs/' + receipt.run_id + '/receipt.json`', '',
    ...(receipt.context_audit ? [(pt ? 'Pacotes de contexto vinculados: ' : 'Linked context packets: ') +
      receipt.context_audit.contexts.length + (receipt.context_audit.diff_review
        ? pt ? '; revisão do diff declarada.' : '; declared diff review.' : '.'), ''] : []),
    pt ? 'Revise o comportamento e as asserções dos testes. Um comando aprovado não comprova sozinho a cobertura semântica; este relatório não autoriza deploy.'
      : 'Review behavior and test assertions. Passing commands alone do not prove semantic coverage; this report does not authorize deployment.',
  ].join('\n');
}

module.exports = { validation };
