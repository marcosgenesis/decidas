# Quite — mapa de PRs do backend multiusuário

Data: 25/12/2026. **Planejamento para discussão; nenhuma implementação, migration ou publicação executada.** Cada T abaixo corresponde a um PR de implementação futuro. O PR deste documento é separado dos oito PRs planejados.

Base: `origin/main` em `a4d8ae54c9fb722a4b27784396668a701869fdca`, merge do [PR #8](https://github.com/marcosgenesis/decidas/pull/8). Fontes: [PLANO-BACKEND](PLANO-BACKEND.md), [CONTEXT](../CONTEXT.md) e ADRs [0010](adr/0010-api-separada-na-cloudflare.md), [0011](adr/0011-conteudo-cifrado-servidor-nao-le.md), [0012](adr/0012-worker-no-mac-de-cada-pessoa.md), [0013](adr/0013-ia-com-a-assinatura-de-cada-pessoa.md), [0014](adr/0014-contrato-app-api.md), [0015](adr/0015-fontes-do-beta.md) e [0016](adr/0016-operacao-privacidade-e-beta.md).

O [plano do PR #4, fechado sem merge](https://github.com/marcosgenesis/decidas/blob/b181daeadc07e9131d4aa1914bf402ab9c0b3005/docs/PLANO-FRENTE-1.md) serve de inventário de tabelas e riscos, subordinado aos ADRs 0010–0016. Não ressuscitar servidor que lê conteúdo, `DECIDAS_USUARIO_ID`, credencial de banco no Mac ou o ADR 0009 reservado.

## Mapa: uma tarefa por PR

“Começa” indica trabalho possível com interfaces/fixtures; “depende” indica o necessário para concluir e integrar o PR. T1 é uma barreira de publicação adicional às dependências funcionais de todas as tarefas.

| ID | Escopo e PR proposto | Começa | Depende para concluir/integrar | Bloqueia |
|---|---|---|---|---|
| T1 | Publicação — `ci/publicacao-segura` | Agora; independente | Nenhuma tarefa | Merge seguro de T2–T8 na `main`; liberação continua manual |
| T2 | API/tipos — `api/contrato-versionado` | Agora; independente do banco e da cifra | Nenhuma tarefa funcional | Contratos finais de T3–T8 |
| T3 | Banco — `backend/banco-multiuser` | Agora: inventário, schema, PGlite, runner | T2 para envelope e persistência de identidade/Lote; T1 para integração do job | Persistência real de T5/T6 e corte de T7/T8 |
| T4 | Cripto + Central — `cripto/conteudo-e-recuperacao` | Agora: biblioteca, Keychain falso e navegador com blobs sintéticos | T2 para consumir o contrato; não espera T3, T5 ou T6 | Conteúdo cifrado, recuperação e migração local de T7; validação final de T8 |
| T5 | API/identidade — `api/pareamento-convites` | Após T2, com repositório falso enquanto T3 avança | T2 + T3 | Autenticação real de T6/T7 e admissão de T8 |
| T6 | API/dados — `api/sincronizacao-atomica` | Após T2, com contexto autenticado falso; em paralelo a T5 | T2 + T3 + T5 para integração ponta a ponta | Troca definitiva de transporte em T7 e beta T8 |
| T7 | Mac — `mac/integracao-api` | Após T2, cliente falso; em paralelo a T4–T6 | T2 + T4 + T5 + T6 | Ensaio de corte e beta completo T8 |
| T8 | Beta/Gmail — `beta/privacidade-gmail-diagnostico` | Agora: cenários sintéticos e textos; contratos após T2 | T3–T7 e T1 para aceite integrado | Liberação: dono + 2, depois 5–10 convidados; Gmail em etapa posterior |

```mermaid
flowchart TD
  T1["T1 · publicação segura"] -. "barreira para todos os merges" .-> M["main pode receber PRs sem publicar"]
  T2["T2 · contrato API"] --> T3["T3 · banco e migrations"]
  T2 --> T4["T4 · cripto e Central"]
  T2 --> T5["T5 · pareamento e convites"]
  T2 --> T6["T6 · sincronização e limites"]
  T3 --> T5
  T3 --> T6
  T5 -->|integração final| T6
  T4 --> T7["T7 · integração Mac"]
  T5 --> T7
  T6 --> T7
  T7 --> T8["T8 · beta, Gmail e privacidade"]
  M --> R["Liberação aprovada"]
  T8 --> R
```

As setas são dependências para terminar, não proibições de começar com doubles. T8 depende também de T3–T6 diretamente para testes de exclusão, isolamento e navegador. Nenhuma destas tarefas autoriza acesso ao Supabase real.

## Cartões para abrir os PRs

### T1 — `ci/publicacao-segura`

**Título:** Impedir publicação de versões intermediárias na main.

- Escopo: `.github/workflows/publicar.yml`, fluxo de liberação e runbook. Hoje `publicar` depende apenas de `testar`, de push na `main` e de `DECIDAS_DOMINIO` não vazio. O ambiente `producao` existe no YAML, mas isso não comprova revisores obrigatórios configurados no GitHub.
- Entrega: separar merge/testes de publicação; liberação explícita de um SHA revisado, com aprovação manual e promoção coordenada de API/Central. Preparar a dependência do job de migration de T3: publicar somente após migration aprovada e bem-sucedida para a mesma liberação. Um merge parcial não vira release por ter CI verde.
- Aceite: matriz simulada de eventos (PR, push em `main`, liberação explícita, aprovação ausente/negada, migration falha, revisão incompleta) demonstra que só a liberação aprovada e completa chega ao passo de deploy. Verificar também caminhos de publicação fora do workflow e documentar a configuração externa de ambientes/revisores necessária.
- Limite: não publicar, não mudar infraestrutura real nem parar launchd. Até a proteção estar efetiva, PRs intermediários ficam em branches sem deploy. T1 deve entrar antes da série; sua configuração externa precisa ser comprovada antes de qualquer liberação.

### T2 — `api/contrato-versionado`

**Título:** Definir contrato versionado compartilhado entre Mac, Central e API.

- Escopo: pacote de tipos/validação sem dependência de Postgres, Cloudflare ou biblioteca de cifra; exemplos e cliente falso. Publicar a interface estável cedo para destravar as outras tarefas.
- Entrega: envelopes de Convite, pareamento, Dispositivo, blob opaco, Lote, listas, ações, revogação, exclusão e erros. Identidade vem da sessão/dispositivo validado na API, nunca de `usuario_id` enviado pelo cliente. Distinguir a chave de assinatura do Dispositivo da chave de cifra do conteúdo.
- Fixar os comportamentos já decididos: `POST /sincronizar` com `idLote`, dados e `lidoAte` na mesma operação; atual/anterior em `X-Versao-Api`; versão mais velha recebe 426 e cliente entra em “só lê”; polling de 30 s e ETag, com atualização ao focar a Central.
- Explicitar como a leitura compatível permanece disponível após 426, quais operações são bloqueadas e o aviso “atualize”; não deixar o modo “só lê” dependente de um endpoint que rejeita toda leitura. Definir limites configuráveis (~60 req/min por dispositivo e usuário, 64 KB/blob, 20 mil registros/usuário), respostas de limite e política de repetição.
- Aceite: fixtures sintéticas compartilhadas validam requisições/respostas, versões, limites, ETag/304 e idempotência. Definir comportamento de reutilização de `idLote` com conteúdo diferente e seu escopo por usuário antes de T3/T6; não deixar novas decisões de produto escondidas na implementação.
- Não contém implementação SQL nem lógica de cifra. Eventuais campos técnicos de referência usam IDs opacos, sem nomes, IDs externos ou texto de mensagem em claro.

### T3 — `backend/banco-multiuser`

**Título:** Adaptar persistência multiusuário para blobs e migrations aprovadas.

- Escopo: `packages/core/src/db/`, migrations/journal/snapshots e novo arquivo de workflow do job de migration; T1 continua dono do workflow de publicação. Inventariar as 14 tabelas atuais e as novas tabelas de controle exigidas por T2/T5/T6.
- Entrega: `usuario_id` obrigatório nas tabelas de dados do usuário, identidade sem default/fallback e todas as relações entre dados com FKs compostas `(usuario_id, id)`. PKs, unicidades, joins e conflitos incluem o dono quando necessário; repetir IDs naturais em A/B não compartilha dados. Registros de controle de Convite ainda não resgatado têm emissor/dono explícito; não criar exceção implícita de dados globais.
- Persistir conteúdo em blobs, mantendo em claro somente os metadados autorizados pelo ADR 0011 (`usuario_id`, Fonte, status, versão, timestamps, tamanho), além das chaves técnicas necessárias ao relacionamento e controle. Título, prazo, remetente, conversa, contatos, VIP e identificadores externos de conteúdo ficam cifrados; não copiar índices antigos que dependiam desses campos.
- Preparar schema/migrations reproduzíveis para staging e produção, que serão **projetos Supabase separados**, não apenas dois schemas SQL no mesmo projeto. Sem criar/acessar nenhum deles nesta tarefa. Auth é externo em produção e simulado no harness PGlite; migration não deve recriar `auth.users` real.
- Job de migration versionado por PR, com aprovação manual, execução antes do deploy, serialização e registro da versão aplicada. Reconciliar o runner antigo com esse único caminho: nenhum `db:migrate` escondido no startup/build/deploy. Arquivos antigos já aplicados não são reescritos.
- Preparar expansão, importação de legado já cifrado e contração coordenadas. O SQL/CI não recebe chave nem cifra texto legado; T7 faz a transformação local. Definir entradas/saídas do backfill, dono explícito, critérios de pausa, conferência e rollback, preservando IDs/estados/cursores.
- Aceite em PGlite com migrations reais: banco vazio, legado sintético, reaplicação do runner, dono ausente/inválido, FK cruzada rejeitada, referência opcional válida, isolamento A/B e falha intermediária sem perda parcial. Ensaio completo de cifra/corte fica bloqueado por T4/T7. Não executar migration remota.

### T4 — `cripto/conteudo-e-recuperacao`

**Título:** Cifrar conteúdo localmente e decifrar a Central no navegador.

- Escopo isolado: biblioteca compartilhada usando bibliotecas estabelecidas, adaptador Keychain do Mac e Central no cliente. Não implementa banco, assinatura do Dispositivo nem endpoints da API.
- Entrega: chave gerada no primeiro pareamento, Frase de recuperação de 12 palavras exibida uma vez, chave no Keychain; recuperação no navegador por frase ou QR do Mac. Sem cópia da chave no servidor. Documentar a interface para T7 acionar geração/recuperação.
- Central consome o contrato de T2, decifra localmente e ordena/filtra/agrupa no navegador. Retirar montagem de conteúdo em server functions; SSR, logs e telemetria não recebem conteúdo/chave. Implementar as escritas cifradas originadas na Central necessárias às ações, sem enviar texto ao servidor.
- Aceite: interoperabilidade funcional Mac/navegador, recuperação e rejeição de dados inválidos com conteúdo sintético; Keychain falso e nenhum segredo real. Troca de usuário/saída limpa chave, cache e filas da sessão anterior. Pode ser concluído contra cliente falso de T2, sem esperar banco/API reais; T8 valida a conexão integrada.
- Revisão externa de segurança da cifra e do fluxo da frase permanece pendente antes de ampliar além dos amigos. Passar testes funcionais não substitui essa revisão.

### T5 — `api/pareamento-convites`

**Título:** Autenticar dispositivos por par de chaves e admitir usuários por Convite.

- Escopo: Worker separado na Cloudflare sobre Supabase Postgres, contexto de autenticação e rotas de identidade. Apenas a API acessa o banco; navegador usa sessão Supabase validada e `claims.sub` confiável.
- Entrega: Convite de uso único criado pelo dono, pareamento de curta duração com aprovação no navegador, máximo de três dispositivos ativos por usuário. Mac gera par de chaves, API guarda somente a pública e valida requisições assinadas; Central revoga o dispositivo removendo sua autorização/chave pública.
- Contrato de pareamento preserva código comparável no Mac/navegador, consentimento e ausência de login Google no Mac. Assinatura do Dispositivo não é a chave que cifra os blobs. Não guardar credenciais Claude nem entregar `DATABASE_URL` ao cliente.
- Aceite: sessões e chaves sintéticas, Convite consumido atomicamente, disputa pelo mesmo Convite, tentativa de quarto dispositivo, expiração, revogação e identidade forjada rejeitadas; persistência em PGlite. Validar acesso autorizado com biblioteca estabelecida e impedir reaproveitamento indevido de requisições autenticadas.
- Entregar middleware/contexto de usuário e dispositivo que T6 possa substituir pelo double durante desenvolvimento. Infra e credenciais reais ficam fora deste PR.

### T6 — `api/sincronizacao-atomica`

**Título:** Sincronizar lotes atômicos e servir blobs com limites, versão e ETag.

- Escopo: rotas de dados no Worker, repositório de blobs e transações; T5 é dono do bootstrap/autenticação, T3 do schema, T2 dos tipos. Leituras e mutações são filtradas pelo usuário validado antes de joins, contagens, limites e locks.
- Entrega: `POST /sincronizar` grava mensagens/blobs, resultado do `idLote` e avanço de `lidoAte` na **mesma transação** de conclusão da leitura (`concluirLeitura`/gravação). Falha em qualquer ponto não avança cursor. Repetição, inclusive após resposta perdida, devolve o resultado anterior sem regravar; mesmo ID em outro usuário não expõe o primeiro.
- Implementar leituras/listas e comandos necessários à Central/Mac, ETag por representação e usuário, 304 e validação de `X-Versao-Api`. Versão mais velha recebe 426 nas operações incompatíveis e mantém o caminho de leitura definido em T2. Intervalo de polling é aplicado pelos clientes T4/T7.
- Limites configuráveis por usuário e dispositivo, tamanho do blob e quantidade total, inclusive sob concorrência; uma recusa não altera cursor, Lote ou dados. Registrar só usuário, rota, status, latência, versão do app e código de erro; nunca body, blob ou credenciais.
- Preservar estado `enviando` antes do envio na Fonte e `incerta` sem reenvio automático. API guarda estados; nunca fala com Fontes nem executa envios.
- Aceite em PGlite: A/B, FK/consulta cruzada, rollback por falha entre gravação e cursor, repetição sequencial/concorrente do Lote, timeout após commit, limite concorrente, versões e ETag sem cruzar usuários. Desenvolvimento pode avançar junto com T5; integração final exige autenticação real de T5.

### T7 — `mac/integracao-api`

**Título:** Substituir acesso direto ao banco por API no worker do Mac.

- Escopo: `apps/worker`, clientes compartilhados e adaptadores dos ciclos locais. Mac deixa de receber/usar `DATABASE_URL`; API é o único acesso remoto ao Postgres.
- Entrega: chamar pareamento de T5, guardar chave privada do dispositivo no Keychain via adaptador e assinar chamadas. Usar T4 para conteúdo, preservando separação das duas chaves. Repetir um envio de Lote com o mesmo `idLote`; não refazer IDs depois de perda de resposta/reinício.
- Adaptar ingestão, triagem, Conectores, Ações, Bot, Resumos/Alertas e Milagre/Linear, mantendo execução e credenciais por pessoa no Mac. Polling 30 s/ETag, modo “só lê” após 426 e avisos no Bot/Central; a chave de banco sai também de onboarding/configuração/distribuição.
- Entregar ferramenta local e runbook para cifrar o legado do dono antes de importá-lo no schema de T3: pausa coordenada, conferência de dono/IDs/contagens/estados, retomada e rollback seguro. Ensaio apenas com dados sintéticos/PGlite. Não operar launchd, Keychain real, assinatura/notarização ou banco real sem autorização específica.
- Aceite: testes com API/Fontes/IA/Keychain falsos e integração local com T3–T6; queda/reinício, pausa, revogação, resposta perdida e `incerta` sem reenvio. Mac desligado mantém leitura/resolução na Central, sem itens novos; envio aguarda o Mac voltar. Nenhum caminho de produção do cliente importa o acesso remoto ao DB.

### T8 — `beta/privacidade-gmail-diagnostico`

**Título:** Preparar beta fechado, Gmail em Teste e controles de privacidade.

- Escopo: testes integrados, controles de conta na API/Central/Mac e runbook de beta. Implementa exportação, exclusão e diagnóstico sobre as interfaces reservadas em T2; não entrega apenas um checklist.
- Entrega: exportar no Mac após decifrar; “Excluir minha conta” apaga todos os dados por usuário e revoga dispositivos; diagnosticar no Mac com Histórico de ações sem texto de mensagens, envio somente por vontade da pessoa. Informar retenção dos backups de até 30 dias; não prometer apagar instantaneamente backups. Verificação operacional dessa retenção fica para liberação autorizada.
- Gmail em modo Teste com fixtures: reconexão após expiração de sete dias e aviso claro, sem emails/contas reais. Preservar Telegram pessoal (sessão no Keychain, `api_id` do beta), Slack por workspace e Linear via Milagre local. Nada é enviado a terceiros nos testes.
- Privacidade: consentimento no pareamento, promessa exata de que os servidores do Quite não leem conteúdo, Claude da pessoa recebe o que passa no pré-filtro, Fontes continuam vendo seus dados; política curta, contato do encarregado e suboperadores, com revisão jurídica ainda pendente.
- Aceite: cenário A/B ponta a ponta com PGlite, nenhum conteúdo de B em A, exportação local, exclusão completa de A sem afetar B e revogação, diagnóstico sem texto, reconexão Gmail e modo offline/426. O CI verde não prova ambiente remoto, CASA ou aprovação jurídica.
- Ordem operacional preservada: dono + 2 com Telegram/Slack/Linear; depois 5–10 por convite; Gmail/controles pós-piloto preparados neste PR e ativados conforme runbook. Cada ampliação exige os gates aplicáveis abaixo. Beta grátis, medir custo por usuário após 30 dias. Nenhuma admissão real neste planejamento.

## Paralelismo e prevenção de conflitos

1. **Onda 1:** T1, T2, T3 e T4 simultâneos. T3 começa inventário/PGlite e T4 começa biblioteca/Keychain falso; ambos fecham os adaptadores depois do contrato T2. T8 já pode escrever cenários e textos.
2. **Onda 2:** com T2 estável, T5 e T6 desenvolvem rotas separadas em paralelo usando doubles; T7 começa transporte e ciclos contra o cliente falso. T3/T4 continuam sem esperar endpoints reais.
3. **Onda 3:** integrar T3 → T5 → T6; concluir T4 em paralelo e então T7 contra API completa. Este é o bloqueio técnico de integração, não uma exigência de desenvolvimento serial.
4. **Onda 4:** concluir T8, ensaiar o corte inteiro localmente e revisar a liberação. Staging real, migration, publicação e expansão do beta são passos operacionais posteriores, aprovados separadamente.

Cada PR precisa compilar e passar seus checks sem depender de arquivos ausentes de outro PR. Usar branches empilhadas apenas quando uma dependência ainda não entrou; registrar base/dependências no corpo do PR e rebater ao integrar. T1 entra primeiro. Desenvolvimento paralelo não significa que todos os PRs possam ser mergeados ou publicados isoladamente.

Propriedade de arquivos: T2 cuida dos tipos; T3 do schema/migrations e workflow próprio; T4 da biblioteca/Keychain e Central; T5 do bootstrap/autenticação; T6 das rotas/repositórios de dados; T7 dos ciclos Mac; T8 dos fluxos adicionais e testes integrados. T1 mantém a orquestração de publicação. Evitar edições concorrentes no mesmo entrypoint/lockfile: combinar exports, dependências e integração antes do rebase, sem criar um nono PR obrigatório.

## Decisões preservadas e pendências

- Cloudflare Worker + Supabase Postgres, worker local, conteúdo cifrado, convite, sessão Supabase no navegador e chave por dispositivo já estão decididos. Sem cadastro aberto, servidor lendo conteúdo, worker na nuvem, credencial Claude compartilhada, cobrança ou troca de arquitetura neste mapa.
- Testes de persistência com **PGlite**, migrations somente por PR e job aprovado. Não acessar Supabase real. Staging e produção são projetos separados a preparar posteriormente; CI local não comprova configuração remota.
- Repositório público: só dados sintéticos. Sem segredos, dados pessoais, emails reais, dumps do legado, logs com payload ou chaves. Autor dos commits: somente `marcosgenesis`, com identidade GitHub do usuário; sem trailers de coautoria nem atribuição a ferramentas.

| Pendência externa | Responsável no mapa | O que bloqueia | O que pode avançar |
|---|---|---|---|
| Resposta escrita da Anthropic sobre `claude -p` | T7/T8 acompanham, dono solicita | Abrir além dos amigos sem resolver a condição do ADR 0013; se negativa, usar API key da pessoa | Implementação e beta fechado nos termos já documentados |
| Confirmação do limite Telegram de 24h | T8 acompanha | Concluir avaliação/descartar a alternativa de bots conectados com base nesse limite | MTProto pessoal escolhido para o beta |
| Google/CASA: blobs cifrados contam como armazenamento? | T8 acompanha com avaliador | Planejar saída de Gmail Teste como se dispensasse avaliação/verificação | Gmail em Teste e fixtures de expiração |
| Revisão jurídica/LGPD | T8 acompanha | Abertura além dos amigos | Política preliminar, consentimento e controles técnicos |
| Revisão de segurança da cifra/frase | T4/T8 acompanham | Abertura além dos amigos | Biblioteca e testes funcionais locais |
| Preços atuais e custo medido após 30 dias | T8 acompanha | Fechar estimativa comercial como fato | Beta grátis, instrumentação sem conteúdo |
| Nome/domínio finais | Dono | Publicação de identidade definitiva | Usar Quite no produto e preservar paths existentes |
| Relação runner antigo/job novo | T3 implementa; T1 integra | Aprovar execução da migration/liberação | Inventário e ensaios PGlite; não supor que já foi resolvida |

## Evidência da base e da publicação

Comandos executados da raiz deste repositório. `git fetch origin main` concluído com exit code 0.

```text
$ git log --oneline -1 origin/main
a4d8ae5 docs: backend para vários usuários (ADRs 0010–0016, plano e CONTEXT) (#8)
```

O padrão literal pedido (`ADR 0010|Plano backend`) não corresponde ao título real, que usa `ADRs 0010` e outra redação. A regra equivalente abaixo confere o título real; o PR #8 também foi consultado no GitHub e está `merged: true`, com o mesmo SHA de merge.

```sh
git log --oneline -1 origin/main | grep -q 'ADR 0010\|Plano backend'
# Exit code observado: 1 (diferença de redação; nenhuma saída).
git log --oneline -1 origin/main | grep -Eq 'ADRs? 0010|Plano backend|backend para vários usuários.*\(#8\)'
# Exit code observado: 0 (nenhuma saída, pois grep -q).
```

O workflow em `.github/workflows/publicar.yml` da base contém:

```yaml
publicar:
  needs: testar
  if: github.event_name == 'push' && github.ref == 'refs/heads/main' && vars.DECIDAS_DOMINIO != ''
```

Isso confirma o risco descrito no PR #4; não comprova se a variável está configurada ou se o ambiente remoto exige aprovação. **A proteção está planejada em T1, não implementada por este documento.**
