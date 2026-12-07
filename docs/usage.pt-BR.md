# Guia de uso do sdd-flow

Na linha 3, specs novas usam Markdown legível e registros técnicos locais.
O CLI requer Node.js 22+, enquanto
a aplicação pode usar outra linguagem. Specs 2.x continuam legíveis; não há conversão automática.
Consulte [formato legível](readable-specs.pt-BR.md) e [privacidade](privacy.pt-BR.md).

O objetivo é metodológico: organização, contexto pertinente e rastreabilidade. O fluxo não cria um orquestrador.
Leia methodology.pt-BR.md para a comparação com as versões analisadas e local-testing.pt-BR.md para testar.
Ao passar para outra fase, o agente recomenda uma nova sessão e pede que você confirme onde quer continuar.
Em uma revisão de plano já escrito, peça a fase e o ID da spec explicitamente. Se a ferramenta permitir,
mantenha o código em modo somente leitura até autorizar a implementação. A confirmação prevista no workflow
orienta o agente; a permissão de escrita é o que impede uma edição antecipada.
Após compactação, transferência ou troca de sessão, o agente recupera a tarefa com `sdd status ID` se necessário
e carrega de novo o pacote de contexto antes de continuar.

Defina documentation.language: pt-BR em config.yaml para os documentos do aplicativo.
Preserve português correto e UTF-8. As instruções do método continuam em inglês, sem impor inglês às specs.
O padrão auto acompanha o idioma do usuário até a escolha da equipe ser registrada no setup.

Para qualidade, TDD/BDD e testes sem ambiente real, leia quality-gates.pt-BR.md.
QUALITY.md é do projeto e só entra automaticamente em plan/validate/close.
No `verify`, falhas em checks `required` impedem a verificação aprovada; checks `advisory` geram avisos.
Checks `external` só são executados com `--run-external`.
A ausência de ambiente pode gerar handoff seguro e conclusão limited, com pendências explícitas.
Isso permite concluir implementação sem afirmar funcionamento externo ou autorizar publicação.

## 1. O que o framework controla

O sdd-flow organiza intenção, contexto, execução e evidências em arquivos versionáveis.
O agente interpreta requisitos e implementa; o CLI verifica estrutura, referências, autorização registrada e execução.
A revisão humana continua responsável por decisões de produto e pela qualidade semântica dos testes.

O framework não intercepta mensagens coladas diretamente em qualquer chat, não mede exatamente os tokens de cada modelo
e não concede permissões nativas às ferramentas. Seus procedimentos orientam o agente; comandos verificam condições objetivas.

## 2. Começar do zero ou adotar um projeto existente

| Situação | Conduta |
|---|---|
| Projeto novo com objetivo pequeno | Configurar o mínimo conhecido e planejar uma primeira entrega verificável |
| Projeto novo com PRD extenso | Preservar o PRD, mapear capacidades e propor specs coesas com dependências |
| Aplicação existente sem sdd-flow | Inspecionar código/configurações/testes e registrar uma baseline observada |
| Aplicação já usando sdd-flow | Atualizar com prévia e atualizar adaptadores quando usados; na 1.x, migrar specs sob demanda |
| Correção pequena | Modo light; tarefas e pesquisa podem ser dispensadas |
| Funcionalidade delimitada | Modo standard, com tarefas por resultado |
| Mudança ampla ou sensível | Modo rigorous, pesquisa e revisão de impacto explícitas |

### Projeto novo

Consulte setup-documents.pt-BR.md para perguntas mínimas, papéis dos documentos e presets opcionais.
sdd init --docs cria os três modelos antigos; sdd docs --types prd,sd,ds,adr,roadmap permite escolher outros.
Esses rascunhos não substituem o entendimento do agente nem representam decisões aprovadas.

Você pode começar com uma descrição do que quer construir. Informe os usuários, o problema, o primeiro
resultado esperado e restrições conhecidas. PRD, ADR/system design, design system, protótipos e exemplos
são fontes opcionais; não é necessário produzir todos esses documentos antes do setup.
O agente registra escolhas conhecidas, propõe decisões materiais em aberto e pede esclarecimentos
somente quando necessários. Documentos que divergem entre si exigem análise, não escolha silenciosa.
Preserve as fontes originais. Para PDF/imagens, use o leitor do harness; no contexto do CLI,
referencie um trecho UTF-8 revisado quando necessário, ligado ao documento de origem.

~~~sh
sdd init --harness claude-code
# ou: sdd init --harness opencode
~~~

Peça ao agente:

~~~text
Leia agents/SETUP.md. Este é um projeto novo. Use os requisitos que forneci,
registre as decisões autorizadas e proponha a primeira entrega verificável.
Não invente escolhas de tecnologia quando faltar uma decisão material.
~~~

O setup preenche o mapa em PROJECT.md, as regras particulares em POLICIES.md e os checks reais em config.yaml.
Cria skills específicas quando há orientação concreta e útil, apoiada em fatos observados ou decisões documentadas, mesmo sem código existente; não inventa decisões técnicas nem exige uma quantidade mínima. Pode manter perguntas materiais em aberto.

### Projeto em desenvolvimento

Rode `sdd init` na raiz. O CLI acrescenta sua seção ao `AGENTS.md` e preserva um `QUICKSTART.md`
já usado pela aplicação. Se você já usa o workflow, siga a seção de atualização.

~~~text
Leia agents/SETUP.md e adote este projeto existente.
Inspecione a arquitetura e os testes reais. Registre fatos observados e incertezas.
Não refatore o aplicativo durante a adoção nem crie specs fictícias para todo o passado.
Depois vamos usar o fluxo na próxima alteração.
~~~

Registre o comportamento relevante em contratos vigentes de capacidade. Não é necessário reconstruir todos os commits antigos.
Uma inconsistência preexistente vira um achado a avaliar; o setup não autoriza corrigir tudo.
O levantamento considera manifests, código, contratos de dados/APIs, interface, convenções, testes e documentos.
Quando esses materiais respondem à questão, o usuário não precisa explicar novamente todo o sistema.
Se código e documentação discordarem, registre comportamento observado e intenção declarada separadamente;
o código existente também pode conter um bug. Testes de baseline só devem rodar após conferir ambiente e efeitos.
A partir daí, cada mudança nova segue o mesmo ciclo de uma aplicação iniciada com o framework.

### Usar diretamente pelo terminal

O mesmo `sdd init` funciona em uma pasta vazia e em um projeto com código. Preencha `agents/PROJECT.md`,
configure os checks que realmente existem em `agents/config.yaml` e rode `sdd doctor`. Para uma mudança
pequena, `sdd new "Primeira mudança" --mode light` cria a spec sem exigir pesquisa ou plano de tarefas.
Preencha as seções de requisitos e aceitação já presentes no `SPEC.md` conforme os [exemplos de formato](formats.md).

Com o ID retornado por `new`, use `sdd check ID` para validar o plano e `sdd approve ID --by "Seu nome"`
depois de revisá-lo. Implemente e rode `sdd verify ID`. Sem suíte automatizada, um critério manual ou de
inspeção pode ser verificado com `sdd evidence ID`: execute o cenário, preencha o arquivo indicado e rode
`sdd verify ID --evidence CAMINHO`. Para encerrar, use `sdd close ID --by "Seu nome"`; inclua `--note` se nenhum
contrato de capacidade foi selecionado. `--archive` move a spec encerrada para o histórico.
Em `approve` e `close`, `--by` identifica a pessoa que autorizou: rótulos como `user`, `agent`, `system` ou o nome
de um modelo local são recusados. Aprovações e fechamentos já registrados continuam válidos.

### Análise de impacto e regressões

Antes de alterar comportamento compartilhado, examine consumidores, contratos e testes pertinentes.
Registre na própria SPEC uma nota curta: áreas afetadas, comportamento a preservar, checks de regressão
e cuidados aplicáveis com dados, migrações, caches ou integrações. Uma alteração isolada pode precisar
de apenas uma frase; não é necessário criar um documento de impacto para toda tarefa.
Compare a baseline disponível e execute os testes relevantes dos consumidores depois da mudança.
Um teste unitário verde da função alterada não basta quando outro módulo depende de seu comportamento.
Distinga regressões introduzidas, problemas anteriores e falta de acesso. Não mude assertions nem repare
áreas alheias silenciosamente para obter um relatório verde. Ausência de ambiente segue o handoff limitado.

O CLI instala a base e valida registros; é o agente que inspeciona e interpreta o projeto.
Essa interpretação precisa ser revisada, especialmente em negócios ambíguos, legados sem testes e fontes divergentes.

## 3. Da solicitação à entrega

~~~mermaid
flowchart TD
  A["Solicitação"] --> B{"Escopo suficiente?"}
  B -->|"Não"| C["Investigar e recortar"]
  C --> D["Spec e aceitação"]
  B -->|"Sim"| D
  D --> E["Implementar e verificar"]
  E --> F{"Regra mudou?"}
  F -->|"Sim"| G["Revisar impacto e autorização"]
  G --> D
  F -->|"Não"| H["Consolidar e encerrar"]
~~~

~~~sh
sdd new exportar-dados --mode standard
sdd context 001-exportar-dados --phase plan
# O agente preenche requisitos, aceitação e tarefas.
sdd check 001-exportar-dados
# Registrar somente autorização realmente dada para esse escopo:
sdd approve 001-exportar-dados --by "Moisés"
sdd context 001-exportar-dados --phase implement --task T01
# Implementar, verificar a tarefa e atualizar seu estado canônico.
sdd verify 001-exportar-dados --scope partial
# Consolidar contratos vigentes e concluir as tarefas.
sdd verify 001-exportar-dados
sdd close 001-exportar-dados --by "Moisés" --archive
~~~

Se nenhuma capacidade duradoura foi alterada, close exige --note explicando isso.
O padrão de instalações novas é step: implementar e verificar uma tarefa e parar para revisão.
Se o usuário autorizar tarefas específicas ou todas as tarefas do escopo, execute esse lote sem parar
entre elas nem repetir a confirmação; não é necessário alterar config.yaml para esse pedido.
Aprovar o plano, por si só, não autoriza executar todas as tarefas no modo step.
Batch também pode ser uma preferência permanente. Atualizações preservam a configuração existente.
Em ambos os modos, verifique e atualize cada tarefa e respeite suas dependências.
Pesquisa é opcional quando a informação já é suficiente, exceto em rigorous.
A validação parcial roda os checks locais configurados mesmo com tarefas pendentes. Uma falha observada
continua sendo falha; a validação parcial nunca autoriza encerrar a spec.

`sdd status ID` indica a próxima tarefa desbloqueada (`next_task`) e a próxima ação (`next_action`) pela
aprovação e pelas dependências registradas. O comando orienta a retomada; revisão e encerramento ainda dependem
dos resultados de verificação atuais. A validação parcial destaca quais critérios aguardam uma tarefa.

Com um adaptador instalado, acione a fase explicitamente, por exemplo `/sdd-implement 001-exportar-dados T01`
ou `/sdd-validate 001-exportar-dados`. Para conferir a validação formal, consulte o recibo de `sdd verify`;
testes executados diretamente dão evidência, mas não geram esse recibo.

## 4. O limite de contexto

O valor padrão é 48.000 bytes do pacote montado pelo comando context.
Não é um limite para o tamanho total do repositório nem uma conversão exata da janela de tokens de um modelo.
Em modelos com janela curta, meça o pacote com o tokenizador do modelo e reserve espaço para mensagens,
saídas de ferramentas e resposta. Use `--inspect` antes de carregar o corpo e `--task` quando houver uma tarefa.
Um projeto grande pode ter um pacote pequeno quando a seleção é pertinente.
Vários arquivos pequenos também podem exceder o orçamento quando selecionados juntos.

~~~sh
sdd context 001-exportar-dados --phase implement --inspect
sdd context 001-exportar-dados --phase implement --task T01 --inspect
~~~

A inspeção mostra tamanho, referências incluídas e omitidas, e o que mudou desde a aprovação ou revisão do contexto.
Ela informa o motivo da seleção ou omissão sem incluir o corpo dos documentos.
A inspeção termina normalmente mesmo se o pacote exceder o orçamento; ela é diagnóstica.
O orçamento é orientativo por padrão (`context.budget_mode: warn`, ou `--budget-mode warn`): o pacote completo é gerado
com um aviso e `fits_budget: false`. Com `strict` (config ou `--budget-mode strict`), o pacote excedido termina com erro
CONTEXT_BUDGET_EXCEEDED e código de saída 1. Pacotes completos dependem da memória e da capacidade do harness.
Isso não modifica arquivos, não remove requisitos e não reprova a aplicação.

O agente deve então:
1. Selecionar a tarefa correta e as referências pertinentes.
2. Usar seções explícitas das fontes grandes.
3. Separar entregas independentes em specs relacionadas, mantendo dependências e contratos compartilhados.
4. Dividir documentação de referência em assuntos coesos, sem cortar regras ao acaso.
5. Aumentar o orçamento somente quando houver justificativa e capacidade na ferramenta/modelo utilizado.

Exemplo de referência a uma parte do PRD:

~~~yaml
sources:
  - path: docs/prd.md
    section: Exportação de dados
context:
  - path: docs/contratos.md
    section: Permissões de exportação
  - path: docs/contratos.md
    section: Formato do CSV
    tasks: [T01]
skills:
  - name: export-ui
    tasks: [T02]
~~~

`tasks` é opcional nas entradas de `context`, `sources`, `capabilities`, `decisions` (chave `path`) e `skills`
(chave `name`). Use IDs do `TASK.md`. Sem `tasks`, a referência é comum à mudança; sem `--task`, o pacote
considera todas as entradas pertinentes à fase. `sources` entra no pacote de pesquisa e planejamento; fica
disponível sob demanda nas demais fases. Políticas obrigatórias e os limites em prosa da spec continuam no pacote.
A verificação final continua considerando a fonte inteira; a detecção de mudanças de contexto compara a seção selecionada.
Nos adaptadores, `/sdd-implement 001-exportar-dados T01` abre diretamente o pacote da tarefa.
Um PRD extenso não deve gerar automaticamente uma única spec enorme.
Também não se deve quebrar uma mudança atômica apenas para atingir um número arbitrário de linhas.

Exemplo de pedido ao agente:

~~~text
Antes de implementar este pedido amplo, siga agents/prompts/intake.md.
Proponha entregas verificáveis e indique quais contratos precisam ser compartilhados.
Se o pacote de contexto não couber, explique o diagnóstico e proponha o recorte.
Preserve todas as regras relevantes e as referências ao documento original.
~~~

O CLI lê referências de até 64 MiB e mantém o limite de 2 MiB para os artefatos internos comuns.
O front matter de cada Markdown também tem limite técnico de 64 KiB; mantenha metadados e planos enxutos.
Nenhum desses controles consegue impedir que uma pessoa cole conteúdo excessivo diretamente no chat.

### Quando uma referência mudou

`sdd approve` registra as versões das referências declaradas na mudança e das instruções do workflow.
`sdd check ID --phase implement` e `sdd context ID --task T01` avisam sobre divergências. Use `--inspect` para
ver os arquivos ou seções afetados, inclusive as regras comuns e o procedimento da fase. Se o comportamento
esperado mudou, ajuste a spec, revise o impacto e reautorize.
Para uma correção editorial ou atualização já prevista no escopo vigente, inspecione sem `--task` e confirme
a revisão de todas as referências da mudança de uma vez, sem alterar tarefas:

~~~sh
sdd context 001-exportar-dados --inspect
sdd context 001-exportar-dados --acknowledge --by "Moisés" --reason "Corrigida a redação da mesma regra"
~~~

Uma aprovação antiga ou um clone sem o registro local pode mostrar `unrecorded` para o contexto ou só para as
instruções. A revisão explícita estabelece uma base para comparações futuras, preservando o escopo e os resultados
de verificação registrados.

### Consultar o impacto de um arquivo ou seção

~~~sh
sdd impact docs/contratos.md --section "Formato do CSV"
sdd impact docs/contratos.md --section "Formato do CSV" --dependents --json
~~~

Consulte antes de alterar uma regra ou escolher regressões para revisar. A saída indica a spec ativa, o tipo
de vínculo (`context`, `sources`, `capabilities` ou `decisions`), a seção declarada e as tarefas, quando houver.
Uma consulta por seção inclui referências ao arquivo inteiro e a seções que a contêm ou estão contidas nela.
Para vínculos por tarefa, o CLI lista os critérios e nomes de checks declarados. `--dependents` acrescenta
uma cadeia de `depends_on` por dependente entre specs ativas ainda não encerradas ou canceladas.

Consulte sem `--section` para incluir todos os vínculos de um arquivo, mesmo se ele foi removido ou o título
mudou. Se o arquivo não existir, a consulta avisa e ainda mostra os vínculos declarados. No Windows,
`sdd impact .\docs\contratos.md` também funciona; continue declarando caminhos relativos com `/` nas specs.
O comando omite fontes confidenciais, não segue vínculos por nome de skill e não infere chamadas de código.
O corpo dos documentos não aparece no resultado.
Ele roda localmente, sob demanda. Use o resultado para escolher o que revisar; as checagens obrigatórias e o
recibo de `sdd verify` seguem sendo necessários.

### Delegação e auditoria sob demanda

Ao delegar, entregue apenas o pacote da fase ou da tarefa. Peça ao subagente critérios atendidos, arquivos
alterados, checagens executadas e limitações; confira o diff antes de integrar. Para auditoria, use `--record`
para registrar localmente o ID, a versão do escopo e os hashes das fontes entregues. O ID sai em `stderr`
ou no campo `context_id` com `--json`.

~~~sh
sdd context 001-exportar-dados --phase implement --task T01 --record
sdd verify 001-exportar-dados --context-id ID_DO_CONTEXTO --reviewed-path src/export.js --by "Moisés"
~~~

Para vincular vários pacotes, repita `--context-id`. `--reviewed-path` e `--by` registram a declaração de quem
revisou o diff e os caminhos conferidos; são opcionais. O recibo do `verify` vincula os pacotes ao resultado dos
checks e indica se escopo, referências declaradas e instruções da fase correspondem aos do pacote. Os registros ficam
no histórico local e são consultados sob demanda. Guardam metadados, não o corpo do pacote ou a transcrição do agente.

#### Implementação em paralelo

Só distribua tarefas simultâneas dentro de um lote autorizado e quando o harness oferecer subagentes nativos
com acompanhamento, cancelamento e recuperação do trabalho. Sem esse suporte ou sem tarefas independentes,
execute em série conforme a autonomia configurada. A confirmação de troca de fase continua valendo.

1. **Distribua tarefas prontas.** O coordenador consulta o `TASK.md` da branch de integração, confere os
   pré-requisitos e evita tarefas que disputem os mesmos arquivos, contratos ou recursos de teste.
   Atribua um ID explícito a cada agente: `sdd status ID` sugere uma próxima tarefa e não a reserva.
2. **Isole as edições.** Com a autorização necessária para operações de Git, use uma branch temporária
   e uma worktree por tarefa concorrente, fora da raiz do checkout de integração. Parta do commit com
   a spec aprovada e os pré-requisitos já integrados. Identifique cada branch e worktree pela spec e
   pela tarefa para encontrá-las na retomada. Arquivos de worktrees aninhadas podem entrar na varredura
   e invalidar a verificação da integração.
3. **Limite o contexto.** Entregue `sdd context ID --phase implement --task T01` com o ID atribuído.
   O subagente confere o estado dos pré-requisitos no pacote e verifica se o código correspondente está
   na própria worktree. No pedido, diga para executar os checks da tarefa e devolver o diff ou commit
   autorizado com os resultados, sem editar `TASK.md` ou `VALIDATION.md` nem executar `sdd verify`
   na worktree da tarefa.
4. **Integre e verifique.** O coordenador confere os diffs, integra e roda os checks pertinentes no código
   combinado antes de marcar cada tarefa como concluída no `TASK.md` canônico. Mantenha `VALIDATION.md`
   e a verificação formal no checkout de integração. Por exemplo, `T01` e `T02` podem rodar juntas;
   `T03`, que depende das duas, parte do estado integrado e verificado.

No [Claude Code](https://code.claude.com/docs/en/worktrees#choose-the-base-branch), as worktrees nativas
ficam por padrão em `.claude/worktrees/` e, quando disponível, partem da branch padrão do remoto.
`worktree.baseRef: "head"` usa o commit local, mas mantém o diretório padrão. Para seguir o isolamento
acima, crie uma worktree irmã com `git worktree add -b NOME ../NOME COMMIT_APROVADO` e inicie uma sessão
do Claude Code dentro dela.

Para vincular a auditoria à verificação, gere com `--record` o pacote que será entregue ao agente a partir
do checkout de integração, na mesma base da tarefa. O ID registrado em outra worktree fica no histórico
local dela e não é copiado pelo Git.

#### Retomada e limpeza após interrupção

Na retomada, mesmo em série, consulte `sdd status ID`, `git worktree list` e o estado e diff dos checkouts
envolvidos. Confirme se a execução anterior ainda está ativa antes de reatribuir a tarefa. Se o código
já foi integrado mas a tarefa está aberta, confira o diff e verifique o código antes de atualizar o
`TASK.md`, sem reaplicar a mudança. Caso contrário, recarregue o pacote da tarefa e retome o trabalho
existente. Use uma nota curta em `TASK.md` apenas quando o bloqueio ou a próxima ação pedirem explicação.

Inicie servidores de teste sob um runner ou supervisor que gerencie os processos daquela execução,
inclusive no cancelamento, sem depender da retomada da conversa. Prefira portas efêmeras e diretórios
temporários por execução. Configure `timeout_ms` para limitar os checks. Uma interrupção abrupta do CLI
pode deixar um processo ativo e `agents/.sdd/lock`, mesmo com timeout configurado.

Encerre apenas processos cuja origem na execução tenha sido confirmada; uma porta ocupada não identifica
o dono. Remova `agents/.sdd/lock` somente após confirmar que nenhuma mutação SDD está ativa naquele checkout.
Limpe apenas os temporários identificados. Antes de remover uma worktree, confirme que o trabalho parou e
que as alterações e evidências necessárias foram integradas ou preservadas. Ao retomar, verifique o estado atual.

## 5. Onde ficam regras específicas, decisões e skills

| Informação | Fonte principal | Carregamento |
|---|---|---|
| Regras essenciais e portáveis do processo | RULES.md | Toda mudança |
| Proibições e obrigações particulares do projeto | POLICIES.md | Toda mudança |
| Stack, mapa de módulos e fontes das convenções | PROJECT.md | Mapa inicial curto |
| Comportamento atual e invariantes de uma capacidade | current/ | Quando a capacidade for afetada |
| Motivo de uma escolha arquitetural | decisions/ | ADR ativo pertinente |
| Procedimento reutilizável de um domínio/tecnologia | skills/NOME/SKILL.md | Quando pertinente |
| Padrão verificável automaticamente | Configuração de lint, tipos e testes | Checks configurados |

Uma regra como “não tornar públicos os dados institucionais” é obrigatória no projeto e não pode depender
da seleção opcional de uma skill. Registre-a em POLICIES.md e implemente controles objetivos onde aplicável.
Um procedimento como “como implementar o acesso a dados neste backend Apps Script” cabe em uma skill.
A escolha arquitetural e seus motivos pertencem a um ADR; o resumo da stack fica em PROJECT.md.
Uma regra de negócio de exportação pertence ao contrato da capacidade e à aceitação da mudança.

SETUP.md é uma orientação para o agente criar/configurar esses materiais a partir de evidências.
O CLI não inventa automaticamente skills perfeitas nem ativa toda skill possível.
Descubra habilidades com sdd skills list e selecione as pertinentes em change.yaml.

~~~yaml
skills: [data-access, export-ui]
~~~

Front matter com name/description permite descoberta estável. O corpo e referências da skill só entram quando necessários.
Mantenha o `SKILL.md` e seus recursos em `agents/skills/`. Git é opcional para usar e verificar uma skill.
A descoberta e a verificação local usam os arquivos presentes e ignoram metadados `.git` de um clone ou submódulo.
Na auditoria pelo índice Git, o CLI inspeciona o commit registrado para a skill quando os objetos estão
disponíveis localmente. Veja [Privacidade e versionamento](privacy.pt-BR.md#antes-de-versionar).
Mantenha POLICIES.md curto; detalhes condicionais devem ser referenciados sem inflar o contexto obrigatório.

## 6. Regras ou decisões que mudam durante o desenvolvimento

### Mudança no escopo ainda ativo

1. Registre o motivo e a nova regra no contrato/spec pertinente.
2. Atualize aceitação e definições das tarefas preservando IDs. Não adapte expectativas apenas para esconder um bug.
3. Inspecione o impacto e registre a revisão:

~~~sh
sdd revise 001-exportar-dados --by "Moisés" --reason "Novo critério de autorização" --dry-run
sdd revise 001-exportar-dados --by "Moisés" --reason "Novo critério de autorização"
sdd approve 001-exportar-dados --by "Moisés"
~~~

A revisão reabre tarefas concluídas/em andamento afetadas e suas dependentes e deixa a aprovação anterior inválida.
Mudanças de políticas, do corpo normativo ou de referências podem reabrir todas as tarefas conservadoramente.
O comando compara metadados e ligações; não consegue inferir sozinho todo o impacto semântico. Revise o resultado.
Depois implemente os ajustes e produza novas evidências. Mudar o código ou o contrato torna o resultado anterior obsoleto.

### Mudança de uma decisão arquitetural

Crie o ADR substituto, preserve o anterior com status superseded e superseded_by e atualize o mapa/contratos.
Selecione a decisão ativa nas specs afetadas. Revise o escopo autorizado e os testes pertinentes.
Não reescreva o passado arquivado para fingir que a nova decisão sempre existiu.

### Mudança na configuração do fluxo

POLICIES.md, config.yaml e PROJECT.md são do projeto e são preservados por update.
Alterar regras obrigatórias, checks, exclusões de verificação ou a política de execução invalida aprovações ativas
que dependam dessa configuração. O orçamento de contexto pode mudar sem alterar a intenção normativa.
Use revise nas mudanças afetadas; configurações não são congeladas para sempre pelo setup.

### Mudança após uma entrega encerrada

Prefira uma nova spec relacionada quando existir um novo objetivo.
Use reopen quando for necessário retomar aquela mesma mudança:

~~~sh
sdd reopen 001-exportar-dados --by "Moisés" --reason "Retomar esta entrega"
~~~

Reabrir remove a evidência corrente de encerramento e exige nova verificação.
As evidências históricas permanecem. Arquivar conserva IDs; não é necessário carregar todo o arquivo histórico em cada sessão.

## 7. Arquivos para rastrear o trabalho

Para renomear, renumerar, arquivar, restaurar ou descartar specs, consulte spec-management.pt-BR.md.
O ID do manifesto é estável e a pasta pode mudar. Status mostra a área ativa; --all inclui registros históricos.
Related registra proveniência opcional. Depends_on representa pré-requisito real; um histórico ausente não deve forçar refazer a spec.
Reconcile diagnostica referências ausentes e sincroniza apenas o inventário observado, sem inventar evidência.

| Arquivo/conjunto | O que registra |
|---|---|
| change.yaml | Identidade, modo, referências, dependências, aprovação atual e estado da mudança |
| SPEC.md | Requisitos e aceitação; justificativas no corpo |
| TASK.md | Plano, único estado das tarefas e notas curtas de bloqueio/próxima ação quando úteis |
| RESEARCH.md | Entrada de pesquisa em standard/rigorous, preenchida com fatos ou justificativa |
| .sdd/history/approval-*.json | Cópias dos escopos aprovados e seus responsáveis/data |
| .sdd/history/revision-*.json | Motivo e impacto registrado das revisões |
| .sdd/history/closure-*.json, .sdd/history/reopen-*.json, .sdd/history/cancel-*.json | Eventos correspondentes de ciclo de vida |
| .sdd/verification.json | Resultado corrente para os inputs testados |
| VALIDATION.md | Resumo legível da verificação corrente |
| .sdd/runs/ID/receipt.json e logs opt-in | Resultado preservado de cada execução |
| current/ e decisions/ | Conhecimento vigente consolidado e justificativas |
| archive/ | Mudanças encerradas |

Se `sdd status ID` indicar `recover-verification`, preserve uma cópia do recibo ilegível e consulte
a execução indicada por `VALIDATION.md`. Confirme a execução no histórico local e restaure o `receipt.json`
daquela mesma execução no caminho indicado pelo CLI. Depois rode `sdd verify ID` novamente. Se faltar a cópia
correspondente, procure-a no backup do projeto. `sdd context ID --inspect` continua disponível para diagnosticar
o contexto enquanto o recibo é recuperado.

Se uma operação de escrita for bloqueada, `sdd doctor --summary` aponta o lock do checkout e o PID registrado
quando disponível. O PID indica o que foi gravado e pode ter sido reutilizado. Confirme que nenhum processo
SDD está usando esse checkout antes de remover um lock remanescente de uma interrupção. `sdd status ID`
continua disponível para consultar a próxima ação.

Retome por SPEC/TASK e resultados atuais. Não crie documentos paralelos de progresso, resumo ou checkpoint
para o fluxo habitual. STATE.md antigo é preservado, mas não é carregado automaticamente; consulte se houver
informações únicas necessárias. Notas não alteram escopo, concluem tarefas ou substituem evidências.
| .sdd/registry.json | Reserva de identidades, inclusive após arquivamento |

Versione os arquivos relevantes no Git e preserve logs/artefatos necessários para reproduzir revisões.
Backups de manutenção e locks temporários não substituem o histórico de projeto.
O digest detecta mudança de inputs; não autentica a identidade de um revisor nem prova sozinho que um teste é semanticamente suficiente.

## 8. Instalar uma versão nova do framework

Atualize o CLI pela versão estável do npm. Depois atualize o workflow em cada aplicativo, a partir da raiz:

~~~sh
npm install -g sdd-flow@latest
sdd --version
cd /caminho/do/aplicativo
sdd update --dry-run
# Revise a prévia antes de aplicar.
sdd update
# Só se usa o adaptador correspondente (ou troque por opencode):
sdd harness claude-code --dry-run
sdd harness claude-code
sdd doctor
~~~

Siga o [guia de migração](migration.md) para specs 1.x. Personalizações de arquivos centrais produzem
conflito e são preservadas. Um bloco desconhecido em `AGENTS.md` também é preservado quando falta o inventário.
Use `--replace-managed` após revisar a prévia e acomodar as regras do projeto.
Na prévia do adaptador, `changes` lista os arquivos a criar ou atualizar; `inventory_changed` indica
se o registro de propriedade precisa ser atualizado. Se `changes` estiver vazio e `inventory_changed` for
`false`, o adaptador já está atualizado. O `sdd doctor` também avisa quando comandos ou skill do adaptador diferem da
versão do CLI. Use `sdd doctor --summary` quando bastarem avisos e erros.

Novas aprovações tratam LF e CRLF como equivalentes nas políticas, mesmo quando os dois aparecem no mesmo
arquivo. Para uma aprovação antiga que já misturava os dois estilos, o CLI pode usar a cópia original do escopo
no histórico local. Se esse registro faltar e o CLI pedir nova aprovação, revise o escopo e registre a autorização
com `sdd approve ID --by "Seu nome"`; `approve` preserva os estados das tarefas.

Para retomar uma mudança, rode `sdd status ID`. `next_action: verify` pede uma verificação quando o recibo
está ausente ou ficou obsoleto; `review-verification` indica um recibo vigente para revisão.
`verification: outdated` avisa que o último sucesso salvo não vale para o código ou contrato atual, mesmo que
`VALIDATION.md` ainda registre aquela execução; os pacotes de `validate` e `close` trazem o mesmo aviso. Atualizar
apenas o CLI mantém o recibo quando os inputs são os mesmos. Se uma atualização do `AGENTS.md` de entrada ou
de outros arquivos cobertos pelo recibo tornar o resultado obsoleto, rode `sdd verify ID` de novo; a aprovação continua
válida se o escopo e as políticas permanecerem iguais.

## Formato e privacidade em 3.0

A configuração padrão é artifact_format: markdown. O frontmatter contém identificação; requisitos,
aceitação e tarefas ficam nas listas do corpo. Marcadores: [ ] não concluída, [x] concluída e [-] cancelada.
Tarefas abertas podem ter Situação: em andamento ou Situação: verificação externa pendente; remova essa nota
ao concluir/cancelar. Os antigos [/] e [>] continuam legíveis. Use rpi-plan.md para os campos exatos. Não crie PROGRESS
duplicando a lista. RESEARCH.md novo começa pending: complete a pesquisa real ou justifique not_needed
fora de rigorous. Registros técnicos novos ficam em .sdd/ dentro da spec, ignorados pelo Git.
Os caminhos antigos continuam funcionando nas specs não convertidas.

Para converter: sdd migrate ID --readable --dry-run, revisar e depois executar sem --dry-run. IDs e estados
das tarefas permanecem; o escopo ativo precisa de nova autorização e verificação. Não se inventam resultados.
Antes de um commit autorizado, execute sdd privacy --staged. Logs completos não são gravados por padrão;
suspeitas em operações locais geram avisos (privacy.local_mode: warn). Material confidencial necessário fica em
agents/.sdd/private/; somente referências selecionadas e autorizadas entram com sdd context ID --include-private.
O contexto comum informa omissões; não deduza requisitos ausentes. Credenciais continuam fora desse pacote.
privacy.sensitive_paths indica fontes privadas. Consulte os guias ligados no início.
