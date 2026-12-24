# Frente 1 — dados isolados por usuário no Quite

Data: 24/12/2026. Estado: **plano para implementação**, sem alteração de código ou banco nesta tarefa. Quite é o novo nome do Decidas (`tudoquite`); os caminhos e identificadores abaixo continuam com os nomes existentes no repositório.

Decisão: [ADR 0009 — múltiplos usuários](adr/0009-múltiplos-usuários.md). Base lida: [README](../README.md), [CONTEXT](../CONTEXT.md), [plano original](PLANO.md) e ADRs 0001–0008, especialmente [0003](adr/0003-supabase-como-banco.md), [0004](adr/0004-ia-via-assinatura-claude-code.md) e [0007](adr/0007-central-na-cloudflare.md).

## Objetivo, limites e dependência

Cada usuário autenticado tem sua própria Central, Pessoas VIP, conversas silenciadas, Conectores, filas, Ações, Histórico e configuração do Milagre. Dois usuários podem ter os mesmos IDs externos sem compartilhar estado. Não há organizações, colaboração ou compartilhamento de Pendências nesta frente.

A Frente 1 entrega identidade propagada, filtros, integridade referencial, backfill e testes. Não entrega novas telas de login, onboarding público, cobrança, renomeação de pacotes/domínio, fuso por usuário, hospedagem do worker ou distribuição de credenciais. Os documentos antigos descrevem o produto atual; este plano e o ADR registram o destino. README, CONTEXT e textos públicos só passam a anunciar múltiplos usuários quando a liberação estiver pronta.

**Dependência da Frente 2:** o repositório não contém sua definição. Para este plano, a interface mínima exigida é execução e credenciais vinculadas à identidade de cada usuário, sem reutilizar as contas do dono atual. A troca de `claude -p`/assinatura por uma solução própria para produto, conforme a restrição registrada no ADR 0004, precisa estar resolvida antes de atender terceiros. Essa implementação e suas escolhas de infraestrutura ficam fora da Frente 1; a divisão deve ser reconciliada com o plano da Frente 2 antes da liberação. A Frente 1 pode ser desenvolvida e testada com dois usuários sintéticos sem essa dependência pronta.

O worker atual continua sendo um processo confiável de um único dono no Mac. Acrescentar filtros não permite entregar a senha privilegiada do banco a outros usuários nem torna esse worker um serviço multiusuário seguro. Cloudflare continua sendo a Central; Supabase continua sendo banco e Auth. Nenhuma migration é executada pelo deploy da Cloudflare.

## Identidade e regras obrigatórias

- Nome no TypeScript: `usuarioId`; coluna SQL: `usuario_id uuid`. É o `sub` validado pelo Supabase Auth, correspondente a `auth.users.id`. E-mail, ID do Telegram, `team_id` do Slack e IDs do Linear não são donos.
- `Usuario` em `auth.ts` passa a conter `id`; `usuarioAtual` exige `claims.sub` válido e conserva a allowlist como admissão. `exigeLogin` entrega esse ID em `context.usuario.id`. Nenhuma server function aceita dono do formulário, URL ou relato do navegador.
- Repositório real proposto: `new RepoDrizzle(db, usuarioId)`, com dono obrigatório e imutável. Funções de persistência independentes recebem esse mesmo argumento obrigatório. `AlvoConta` e `Leitura` carregam o dono, e uma leitura não pode ser concluída em contexto diferente.
- O worker e `pnpm acao` recebem `DECIDAS_USUARIO_ID`, configurado explicitamente para o dono da instalação e validado contra o Auth antes de iniciar ciclos. Ausência, UUID inválido ou usuário inexistente interrompem a inicialização. Não há fallback para allowlist, primeira conta ou primeira linha do banco. A configuração é identidade operacional de um processo confiável, não autenticação de terceiros; o vínculo autenticado definitivo é dependência da Frente 2.
- Toda consulta aplica dono **no SQL**, antes de ordenar, agrupar, limitar ou travar. Escritas, exclusões, subconsultas e conflitos usam o mesmo escopo. IDs conhecidos não dispensam filtro. Joins incluem igualdade de donos além dos IDs.
- Inserções recebem dono do contexto confiável; `usuario_id` nunca muda em um update/upsert. Nenhuma API comum permite transferir dados entre donos.
- Recurso de outro usuário responde como inexistente. Logs e Histórico não revelam título, estado, nome, texto ou existência do recurso de terceiro. JSON de mensagens, resultados da IA e relatos do navegador são dados, nunca origem de autoridade.
- Manter RLS habilitado e sem políticas de acesso direto para `anon`/`authenticated`. A conexão Postgres privilegiada atual ignora RLS (`db/index.ts`): o isolamento desta frente é imposto pelo servidor e pelas FKs, não por `auth.uid()` nem pela chave anônima. Não usar `SET` de usuário em conexões compartilhadas/Hyperdrive. RLS por dono com papéis restritos exige uma decisão própria caso a Frente 2 mude a fronteira de confiança.

## Modelo final em `packages/core/src/db/schema.ts`

As **14 tabelas** ganham `usuario_id NOT NULL`, sem default, com FK para `auth.users(id)`, `ON DELETE RESTRICT` e sem transferência por cascata. Excluir uma conta exige um fluxo explícito posterior; apagar o usuário no Auth não deve apagar silenciosamente todo o histórico. Declarar a referência ao schema `auth` como tabela externa gerenciada pelo Supabase; o gerador de migrations não pode criar, alterar ou remover `auth.users` em produção.

Na tabela abaixo, `U` significa `usuario_id`; nomes de índices são propostas. PKs UUID geradas pelo servidor permanecem estáveis. Os índices únicos `(U,id)` em Pessoa, Pendência e Ação permitem FKs compostas. Toque e Chat têm IDs recebidos do cliente e passam a ter PK composta para evitar que a reutilização de um ID por B alcance o upsert de A.

| Tabela | Chave primária e unicidade finais | Índices de acesso e relações |
|---|---|---|
| `conector` | PK `(U, fonte, conta_id)` substitui `(fonte, conta_id)` | A PK atende listagem por dono/Fonte; índice `(U, precisa_de_voce, pausada, avisado_em)` para avisos. Cursor, pausa, falhas e conta única são por dono. |
| `pessoa` | Manter PK `id`; UNIQUE `(U,id)` | Índice `(U,vip)` para Pessoas. |
| `pessoa_contato` | PK `(U,fonte,identificador)` | Índice `(U,pessoa_id)`; FK composta para Pessoa, `CASCADE`. O mesmo contato pode pertencer à Pessoa de A e a outra de B. |
| `conversa_ignorada` | PK `(U,fonte,conversa_id)` | Índice `(U,criado_em)` para ordenação das silenciadas. |
| `mensagem_vista` | PK `(U,fonte,mensagem_id)` | A PK atende deduplicação, inclusive mensagens enviadas. Sem FK para Conector: desconectar não apaga o histórico. |
| `pendencia` | Manter PK `id`; UNIQUE `(U,id)`; substituir `pendencia_origem_uq` por UNIQUE `(U,fonte,mensagem_id,titulo)` | Substituir índices de status e conversa por `(U,status)` e `(U,fonte,conversa_id)`; adicionar `(U,pessoa_id)`, `(U,criada_em)` e `(U,resolvida_em)` para FK, contagem/Alertas e resolvidas/descartes. FK `(U,pessoa_id)` para Pessoa; regra de exclusão detalhada abaixo. |
| `acao` | Manter PK `id`; UNIQUE `(U,id)` | FK `(U,pendencia_id)` para Pendência, `CASCADE`; índices `(U,pendencia_id)`, `(U,status,executar_apos)` substituindo `acao_status_idx`, e `(U,criado_em)` para Histórico. |
| `evento` | Manter PK `id` | FK opcional `(U,pendencia_id)` para Pendência, `CASCADE`; substituir índice por `(U,pendencia_id,criado_em)`. Eventos sem Pendência também têm dono. |
| `toque` | PK `(U,id)` substitui `id` | FKs opcionais `(U,pendencia_id)` e `(U,acao_id)`, ambas `CASCADE`; substituir índices por `(U,tocado_em)`, `(U,acao_id)` e adicionar `(U,pendencia_id)`. Upserts usam `(U,id)`. |
| `fila_triagem` | Manter PK `id`; UNIQUE `(U,fonte,mensagem_id)` substitui `fila_mensagem_uq` | Índice `(U,prioritaria,criado_em)` para lote e `(U,aguardando_ate)` para espera. Confirmar plano de consulta em base representativa. |
| `fio_participado` | PK `(U,fonte,conversa_id,fio)` | Índice `(U,fonte,ultima_em)` para reabrir threads recentes; o prefixo de workspace não substitui dono. |
| `milagre` | PK `U`; remover `id`/default `'unico'` | Uma configuração por usuário, com FK ao Auth. Ausência de linha significa desligado apenas para esse dono. |
| `chat_milagre` | PK `(U,id)` substitui `id` | FK `(U,pendencia_id)` para Pendência, `CASCADE`; índices `(U,pendencia_id,criado_em)` e `(U,status,criado_em)` substituem os atuais. |
| `resumo_envio` | Manter PK `id`; remover UNIQUE global de `previsto_para` e criar UNIQUE `(U,previsto_para)` | Reserva do horário independente por usuário. IDs em `pendencias` JSON são apenas os selecionados pelo repositório desse dono. |

FKs compostas referenciam `(usuario_id,id)` dos pais, nunca só `id`. É insuficiente ter duas FKs separadas para usuário e Pendência: elas aceitariam uma Ação de A ligada à Pendência de B. Relações opcionais mantêm apenas o ID do pai anulável; dono nunca é nulo.

Para `pendencia.pessoa_id`, substituir o atual `ON DELETE SET NULL` por **RESTRICT** na FK composta. Se futuramente for necessário apagar uma Pessoa, uma transação primeiro desvincula suas Pendências do mesmo dono e depois a exclui; os Contatos continuam com cascata. Isso evita que um `SET NULL` genérico tente apagar também o dono obrigatório. Não há exclusão de Pessoa na interface atual.

Não criar FK de Pendência/Mensagem para Conector, pois remover conta deve preservar histórico. Não criar FK de Chat para Toque: o rastro é gravado em melhor esforço e não pode impedir o pedido de Chat. O vínculo lógico passa a ser `(U,id)`. JSONs (`evento.dados`, `resumo_envio.pendencias`, retratos e mensagens) não têm FK interna: seus IDs só podem ser produzidos/consumidos após validação no escopo; nunca alimentam buscas globais.

## Mapa de funções e origem do dono

### `packages/core/src/central/*`

O dono de todos os itens desta seção vem do construtor do repositório, abastecido pelo servidor web ou pelo processo worker. Funções livres recebem o mesmo `usuarioId` explicitamente, inclusive dentro de transações.

| Arquivo e funções existentes | Mudança planejada |
|---|---|
| `drizzle.ts`: `RepoDrizzle.carregar` | Filtrar Pendências, joins de Pessoa/conversas ignoradas, cobranças/Eventos, últimas Ações, Conectores, Milagre e Chats. Filtrar antes de qualquer `distinct`, agregado ou limite. |
| `drizzle.ts`: `executar`, `desfazer`, `preferir`, `#preferir`, `vipPorContato`, `silenciar` | Encaminhar dono às transições e rastro; validar dono antes de ler estado/contato; restringir atualização em massa de Pendências pelo contato; inserir Pessoas, Contatos, silêncios e Eventos com dono. |
| `drizzle.ts`: `carregarPessoas`, `executarPessoas`, `#executarPessoas` | Isolar VIPs, Contatos, contagens, nomes recentes e silêncios. `vip_pessoa` deve recusar Pessoa ausente/estrangeira antes de criar Evento ou Toque aceito. |
| `drizzle.ts`: `carregarConectores`, `executarConector`, `idTelegram`, `executarMilagre` | Isolar contagens de sete dias, workspaces disponíveis, configuração e destino do Bot. Comando sem `contaId` significa todas as contas da Fonte **do dono**. |
| `drizzle.ts`: `carregarHistorico`, `relatar` | Propagar dono ao rastro, também na busca por prefixo de código. |
| `vida.ts`: `travar`, `mudar`, `agir`, `desfazer`, `suspeitar`, `fecharPelaFonte` | Travar e alterar por dono + ID. Criar Ações/Eventos/Toques com dono na mesma transação. Guardar a ordem de travas e a semântica de versão/Desfazer. |
| `vida.ts`: `iniciarEnvio`, `concluirEnvio`, `falharEnvio`, `devolverInterrompidos` | Reservar somente a fila do dono; `Envio` carrega esse contexto. Concluir, deduplicar e recuperar apenas os envios desse usuário. Preservar ADR 0006. |
| `estado-conector.ts`: `daConta`, `listarContas`, `executarComando`, `abrirConta`, `travar` | Toda seleção/chave/conflito inclui dono. `abrirConta(..., unica: true)` remove apenas a conta anterior do mesmo dono/Fonte. |
| `estado-conector.ts`: `leituraDevida`, `concluirLeitura`, `falharLeitura`, `gravarAoVivo`, `informarConexao`, `contasParaAvisar`, `marcarAvisada` | `Leitura` conserva dono da conta; callback de ingestão recebe o mesmo escopo. Trava, cursor, pausa, recuo e aviso ficam isolados, inclusive ao remover/reconectar durante uma leitura. |
| `rastro.ts`: `linhaDe`, `gravarAceito`, `conferir`, `gravarRecusa`, `comRastro`, `relatar`, `lerHistorico` | Incluir dono em escrita, conferência, upsert, busca inicial e buscas complementares de Ações/Toques/Eventos/Pessoas. Em relato com ID estrangeiro, guardar só o dado do solicitante e referências nulas, sem copiar retrato/nome do outro. IDs de Ação e Pendência informados juntos devem representar a mesma relação. |
| `milagre.ts`: `lerMilagre`, `executarMilagre`, `chatsDas`, `gravarConferencia` | Configuração e workspaces por dono; upsert por `usuario_id`; consulta de Pendência e deduplicação de Chat com dono. |
| `milagre.ts`: `gravarIssues`, `terminar`, `concluirChat`, `falharChat`, `falharChatsInterrompidos`, `proximoChat` | Isolar busca/criação/fechamento de issues, reservas, expiração, recuperação e Eventos; joins com Pessoa/Pendência incluem dono. |
| `memoria.ts`, `demo.ts`, `historico-demo.ts`; interfaces em `tipos.ts`, `pessoas.ts`, `conectores.ts`, `milagre-tipos.ts` | Não fazem SQL; manter contratos e demonstração sem acesso a dados reais. Nenhum repo mutável da demonstração pode ser reutilizado como repo autenticado. Fixtures de banco passam a ter dono explícito. |
| `historico.ts`, `transicao.ts`, `toque.ts`, `index.ts`, `resumirFontes` | Funções puras, montagem/exportação não ganham consulta artificial. Recebem somente linhas já isoladas; atualizar tipos/exportações necessários e cobrir que nenhum agregado reintroduz dados externos. |

### Pré-filtro, ingestão, triagem e execução

| Arquivo e funções | Origem e aplicação do dono |
|---|---|
| `packages/core/src/triagem/prefiltro.ts`: `prefiltrar`, `chaveConversa`, `ContextoPrefiltro` | Não acessam banco. Acrescentar dono ao contexto/envelope interno da ingestão e rejeitar contexto de outro dono. `chaveConversa` pode continuar `fonte:conversaId` **dentro de um contexto exclusivo**; qualquer cache compartilhado precisa incluir `usuarioId`. Não usar `doUsuario` como identidade do Quite. |
| `apps/worker/src/ingestao.ts`: `ingerir`, `contatosVip` | Recebem dono do Conector/worker. Filtrar Pendências abertas, conversas ignoradas, Contatos/Pessoas VIP e Mensagens vistas; inserir vistas/fila com dono, com deduplicação independente. O JSON da Fonte não pode sobrescrever o dono do envelope. |
| `apps/worker/src/triagem.ts`: `cicloTriagem`, `falhou` | Um ciclo e lote por dono, antes do `LIMIT 30`. Filtrar Pendências abertas, Pessoas, últimos 15 descartes e Contatos enviados à IA. Persistir novas Pendências/Eventos; restringir cobrança, suspeita, espera por limite, tentativas, descarte e exclusão de fila ao mesmo dono. Resultado da IA só pode referenciar IDs do conjunto autorizado de Pendências do lote. `reviver` continua conversão pura; não recupera identidade de JSON. |
| `apps/worker/src/bot.ts`: construtor de `BotDecidas`, `obterDono`, `enviar`, `botao`, `#acompanharEnvio` | Instância recebe UUID do Quite e repo correspondente. `obterDono` resolve o ID Telegram daquela instância; não confundir as duas identidades. Validar remetente **e chat privado** para callbacks/comandos, validar alvos no repo, invalidar cache do Telegram ao trocar conta. Token e mapas de teclado pertencem à instância/dono. |
| `bot.ts`: `cicloContasParadas`, `cicloResumo`, `cicloAlertas` | Isolar avisos e marcações; reserva/atualização/liberação de Resumo por dono, com unicidade `(U,previsto_para)`. Filtrar candidatas e subconsulta `not exists` de Evento de Alerta por dono; nunca mandar contagem/texto de outro usuário. |
| `apps/worker/src/slack/conector.ts`: `ConectorSlack.#sincronizarEquipes`, `ciclo`, `#descarregar`, `#ler`, `#salvarFios` | Instância é vinculada ao dono antes de abrir Socket Mode. Filtrar contas e `fio_participado`, inserir fios com dono e repassá-lo a ingestão, cursor e status. `Equipe.alvo` conserva dono. IDs de workspace/canal iguais em A e B não compartilham fios, buffers, tokens ou cursores. |
| `slack/conector.ts`: `Equipe.processar`, `evento`, `registrarFio`, `ler`; `ConectorSlack.enviar` | Estado em memória pertence à instância do dono. `enviar` só recebe Ação reservada nesse escopo e usa a equipe/credencial dessa instância. Helpers puros de formatação/paginação não precisam de filtro SQL. |

Também é obrigatório fechar os caminhos que chamam essas funções, mesmo fora da lista inicial:

- `apps/worker/src/index.ts`: resolver e validar dono antes de criar Bot, Triador e Conectores; passar a `tick`, `tickAcoes`, `tickMilagre` e a `lerMilagre`. Não percorrer todos os usuários com as credenciais locais.
- `apps/worker/src/conta-unica.ts`: `LeitorContaUnica.ciclo` e alvos das contas Telegram/Gmail carregam dono em abertura, recuperação, leitura e ingestão. Propagar pelos construtores/ciclos de `telegram/conector.ts` e `gmail/conector.ts`; preservação de conta única passa a ser por usuário.
- `apps/worker/src/acoes.ts`: `cicloAcoes` recebe dono e só entrega envios ao conjunto de Conectores vinculado a ele; propagar às funções de `vida.ts`, incluindo recuperação inicial.
- `apps/worker/src/milagre/linear.ts`: `ConectorLinear.ciclo`/`#conferir`; `milagre/chats.ts`: `AbridorDeChats.ciclo`; passar dono a todas as funções do Core. CLI/perfil local continuam exclusivos do dono configurado até a Frente 2.
- `apps/worker/src/ver-acao.ts`: criar repo com dono obrigatório também para busca por prefixo. Scripts de simulação/login que criem repos, contas ou chamem ingestão devem exigir o mesmo contexto; dados artificiais nunca usam automaticamente o dono real.

### `apps/web/src/server`

| Arquivo e funções | Mudança planejada |
|---|---|
| `auth.ts`: `Usuario`, `usuarioAtual`, `exigeLogin`, `obterSessao` | Expor `id` a partir de `claims.sub` validado; sessão real sem ID não entra. Demonstração usa identidade explicitamente fictícia e nunca abre banco real. Não mudar fluxo de `entrarComGoogle`/`sair` nesta frente. |
| `supabase.server.ts`: `supabaseServidor`, `emailPermitido`, `authConfigurada` | Cliente continua por requisição. Allowlist continua admissão, não dono. O callback em `routes/auth/callback.ts` conserva essa verificação. Não ampliar acesso público durante os PRs intermediários. |
| `plataforma.server.ts`: `abrirRepo` | Receber dono, compartilhar no máximo a conexão `Db`, e criar repo real com dono por requisição; remover o singleton global `Promise<Repo>` para dados reais. Não guardar “usuário atual” numa variável global. Demonstração continua separada. |
| `plataforma-nuvem.server.ts`: `abrirRepo` | Receber dono e montar `RepoDrizzle(criarDbNuvem(...), usuarioId)` por requisição; preservar Hyperdrive e ausência de Keychain. Nenhuma migração ou credencial de Fonte sobe para a Cloudflare. |
| `central.ts`: `carregarCentral`, `agir`, `preferir`, `desfazer`, `carregarPessoas`, `agirPessoas`, `carregarConectores`, `agirConectores`, `agirMilagre`, `carregarHistorico`, `relatarToques` | Usar `context.usuario.id` de `exigeLogin` em toda chamada de `abrirRepo`. Schema de entrada não oferece seleção de dono. `receber`/`doServidor` não derivam identidade do Toque. |
| `central.ts`: `conectarSlack`, `testarBot`, `agirConectores` ao remover Slack, `carregarConectores` ao consultar Bot | Antes de qualquer leitura/escrita no Keychain, chamada externa ou remoção, exigir que o usuário autenticado seja o dono configurado deste Mac. Validar posse da conta antes de removê-la. Outro usuário pode acessar sua Central isolada, mas não usar os segredos do Mac do dono. Na nuvem as operações continuam indisponíveis. |

As filas otimistas e de Toques em `apps/web/src/lib` também merecem revisão na troca de sessão: limpar/particionar por UUID os dados persistidos no navegador e invalidar cache de rotas. Um relato de A pendente no navegador não pode ser reenviado autenticado como B. Isso é parte do isolamento, sem redesenhar o login.

## Migration e atribuição do legado

Não criar SQL executável nesta tarefa. A sequência abaixo define as futuras migrations em `packages/core/drizzle/`, incluindo snapshots e journal. Os números `0008`/`0009` pressupõem que `0007_milagre.sql` continue sendo a última migration; ajustar se outra chegar primeiro. A numeração de ADR é independente.

1. **Expansão (`0008_usuario_expansao.sql`, PR 1):** adicionar `usuario_id` anulável às 14 tabelas, sem default e sem remover chaves antigas. Preparar índices e FKs de dono que aceitam nulos durante a transição. Nenhuma linha é atribuída por e-mail automaticamente. Aplicar em staging e no banco existente antes de qualquer código que selecione a nova coluna. Nessa etapa continuam permitidos apenas o dono atual e os binários antigos; nenhum segundo usuário.
2. **Preparação do corte (PR 5):** obter o UUID do usuário atual no Supabase Auth e conferir a correspondência com sua sessão autorizada. Configurar explicitamente `DECIDAS_USUARIO_ID` no Mac. Criar backup verificável e ensaiar restauração; registrar contagens por tabela e estado das filas. Não versionar UUID pessoal, e-mail, dump nem segredo. Se houver indício de dados de mais de uma pessoa já misturados, abortar: a atribuição integral a um dono deixa de ser válida.
3. **Entrada da migration:** um runner de migração controlado recebe `DECIDAS_USUARIO_LEGADO_ID`, valida UUID e existência em `auth.users`, e fornece o valor à migration final na **mesma conexão/transação**, por parâmetro e configuração local `decidas.usuario_legado_id`. O SQL usa `current_setting('decidas.usuario_legado_id', true)` e falha com explicação quando há legado e falta identidade válida. Exportar uma variável no shell não basta para o atual `drizzle-kit migrate`; o runner e sua integração ao comando `db:migrate` precisam entrar no PR 5 e ser testados. Banco novo vazio dispensa dono legado, mas mantém todas as constraints finais. Não alterar migrations já aplicadas.
4. **Pausa coordenada:** suspender escrita na Central local e na Cloudflare e parar worker, Bot, CLI/simulações que escrevem. Esperar envios em andamento terminarem. Se houver envio/Chat interrompido, preservar estado para recuperação conservadora pelo worker do mesmo dono (ADRs 0006/0008). Impedir que o launchd reinicie o binário antigo durante o corte.
5. **Contrato (`0009_usuario_obrigatorio.sql`, PR 5):** em transação, com locks nas tabelas, validar que donos já preenchidos não contradizem o UUID confirmado e preencher **todas** as linhas nulas das 14 tabelas com ele. Incluir Eventos/Toques sem pai, fila com corpo, fios, Resumos e configuração `milagre.id='unico'`. Não reconstruir Pendências, IDs, textos, cursores, timestamps ou versões. Validar pais/filhos com o mesmo dono antes de substituir FKs.
6. **Constraints finais:** criar as unicidades de pais; trocar FKs, PKs naturais, PKs de Toque/Chat, índices e conflitos conforme a matriz. Converter `milagre` para PK por dono e retirar `id`. Remover unicidades globais que impediriam repetir origem/horário em outro usuário. Exigir `NOT NULL` e as FKs ao Auth. A migration não cria o schema Auth real. Confirmar zero nulos/órfãos/cruzamentos, contagens preservadas e RLS ligado antes do commit.
7. **Retomada:** instalar as versões prontas dos PRs 2–5 no Mac e publicar a Central correspondente, ambas com dono obrigatório. Validar em staging os dois usuários; em produção conferir o dono atual e a preservação de fila/cursores/Histórico. Só então retomar escritas e processamento. Novos usuários dependem ainda da Frente 2; não usar o Claude/Keychain/Milagre do dono para atendê-los.

Reexecução usa o journal da migration: versão já aplicada não reaplica backfill nem muda dono. Se a transação falhar, nenhum backfill parcial fica; corrigir a entrada e repetir. Testar também ausência de `auth.users` no ambiente de destino: falhar, nunca criar usuários de produção implicitamente.

**Rollback:** antes de admitir outros usuários, manter tudo pausado e restaurar o backup/versão compatível se necessário, sob aprovação operacional. Depois que B tiver dados, nunca remover `usuario_id`, restaurar binário com consultas globais nem reatribuir tudo a A. Manter indisponível e corrigir para frente; restauração passa a exigir recuperação de todos os donos e tratamento explícito das escritas posteriores. Não reexecutar envios incertos.

## Testes que demonstram isolamento (a implementar)

Usar o Postgres embutido já adotado (`packages/core/src/db/teste.ts`, PGlite), executando as migrations reais. Criar apenas no harness um `auth.users` mínimo com UUIDs sintéticos A e B; criar cenários em banco vazio e em snapshot anterior ao backfill. Não usar mocks de Drizzle como prova de integridade. Para locks, concorrência real, permissões/RLS e papel privilegiado, complementar em Postgres/Supabase de staging; não afirmar que PGlite prova a configuração de produção.

Cada teste deve conferir resultado de A **e** estado de B antes/depois; o banco deve ter linhas de ambos, não apenas um repo fake por teste. Repetir IDs externos, contato, workspace, conversa, título, thread e horário de Resumo entre A e B. Repetir também o ID recebido do cliente em Toque/Chat. Para entidades com PK global, usar IDs distintos e tentar acessá-los pela identidade oposta.

| Grupo / arquivos previstos | Evidência de aceitação |
|---|---|
| `db/isolamento.test.ts` e `db/migracao-usuarios.test.ts` (novos) | Inserir sem dono ou com dono inexistente falha; natural keys iguais em A/B coexistem, repetição no mesmo dono deduplica; FK cruzada de Contato, Pendência, Ação, Evento, Toque e Chat falha. Relação opcional nula continua válida. Exclusão respeita RESTRICT/cascatas e não atinge B. |
| Migration de legado | Popular cada uma das 14 tabelas no schema antigo; migrar com A e comparar contagens, IDs, corpos/rascunhos, versões, estados e cursores. A vê tudo, B vê vazio. UUID ausente/inválido/inexistente, dono conflitante e falha intermediária abortam sem parcial. Banco vazio e segunda execução do runner funcionam. |
| `central/isolamento.test.ts` (novo), `vida.test.ts`, `historico.test.ts` | Central/Pessoas/Conectores/Histórico de A não incluem linhas, nomes ou contagens de B; responder/adiar/feito/descartar/reabrir/desfazer/VIP/silenciar sobre IDs de B não mudam B. Busca por prefixo de Ação/Toque de B não revela informação. |
| Rastro | B relata o mesmo `toque.id` de A: não altera texto, resultado nem `resposta_perdida` de A. Recusa/relato com referências de A não copia seu retrato; referências ficam nulas e sem consulta global. IDs próprios porém inconsistentes de Ação/Pendência são recusados. |
| `estado-conector.test.ts`, `conectores.test.ts`, `conta-unica.test.ts`, `slack/conector.test.ts` | Pausar/sincronizar/remover/reconectar/avisar A deixa B intacto, inclusive mesmo workspace e comando sem conta. Troca de conta única de A não remove B. Cursor e gravação de mensagens são atômicos para o dono; fios e buffers não atravessam instâncias. |
| `apps/worker/src/ingestao.test.ts` e `triagem.test.ts` (novos), `prefiltro.test.ts` | Mensagem vista/silenciada/VIP em A não muda ingestão de B. Contexto errado do pré-filtro é recusado. Spy do Triador prova que lote, abertas e descartes de A não contêm B. Resposta da IA citando ID de B é rejeitada; cobrança/suspeita, rate limit, recuo e exclusão de fila só mudam A. |
| `acoes.test.ts`, `vida.test.ts` | Worker A reserva/envia/conclui apenas A; enviador de B não é chamado. Recuperar A após queda não transforma envios de B em incertos. Mesmo dono mantém Desfazer e a regra de não reenviar na dúvida. |
| `bot.test.ts` | Dois usuários reservam o mesmo horário e recebem somente seus Resumos; erro de A não libera reserva de B. Callback com ID de B não muda B; remetente errado e chat em grupo não passam. Alertas/avisos/status de envio e cache de Telegram não vazam após troca de conta. |
| `milagre/milagre.test.ts` e testes de Core | Ligar/desligar, workspaces, issues com mesma chave, pedidos de Chat com mesmo ID, expiração e recuperação ficam isolados. CLI de A nunca recebe texto de B e nenhum Chat de B é aberto/fechado por A. |
| `apps/web/src/server/isolamento.test.ts` (novo) | Duas sessões validadas no mesmo processo alternam e concorrem sem reutilizar repo de outro dono. Testar plataformas Mac/nuvem, ausência de sessão/sub, entrada forjando `usuarioId` e todos os handlers da matriz. Usuário B não lê/escreve/remove Keychain nem chama Bot/Slack com tokens de A. |
| `apps/web/src/lib/toques.test.ts` e `fila-otimista.test.ts` | Trocar de A para B limpa/particiona cache e fila persistida; não mostra nem reenvia texto de A como B. |
| Staging | Sessões A/B com papel e pool reais; concorrência das reservas/envios, repetição de requisições na Cloudflare, leitura/escrita direta como `anon`/`authenticated` negadas. Nenhuma mensagem externa real: usar enviadores/triador/CLI controlados. Registrar planos de consulta e tempos com volume representativo. |

Os testes de isolamento acima são entregas dos PRs futuros. Passar os testes atuais neste PR documental prova apenas que a documentação não prejudicou os checks existentes; não prova que o produto já isola usuários.

## Ordem de PRs e critérios de avanço

| Ordem | Conteúdo concreto | Critério / dependência |
|---|---|---|
| **PR 0 — este trabalho** | Este plano, ADR 0009 e evidência dos checks atuais. Nenhum TypeScript, SQL, configuração de produção ou tela alterada. | Plano disponível no Chat antes de código; revisão da decisão. |
| **PR 1 — expansão compatível** | Schema com dono temporariamente anulável, migration aditiva 0008, journal/snapshot, harness Auth e fixtures A/B. Procedimento para conter publicação automática durante o restante da série. | Aplicar expansão antes de subir código que lê a nova coluna; testes legados e novos de expansão passam; manter somente dono atual. |
| **PR 2 — identidade de ponta a ponta** | Tipo/contexto de dono obrigatório, `auth.ts`, factories de repo, configuração/validação do worker e CLI; atualizar **todos** os chamadores e fixtures para novas assinaturas no mesmo PR, inclusive Bot/Conectores/triagem. Guardar Keychain pelo dono local, separar demo/cache de sessão. | `typecheck` não depende de PR posterior; testes de origem da identidade e acesso ao Keychain passam. Ainda não publicar: consultas não estão todas isoladas e há legado nulo. |
| **PR 3 — persistência e web isoladas** | Filtros/escritas/joins em Core e handlers web conforme matrizes, incluindo vida, rastro, Milagre e estado de Conector. Preparar o comportamento final de chaves/upserts. | Testes A/B de Core/web e de payloads forjados. Rodar contra schema final de teste preparado em fixture descartável, sem fingir que a migration final já existe em produção. Não publicar isoladamente. |
| **PR 4 — worker isolado** | Ingestão, pré-filtro, triagem, Ações, Bot, Slack, Telegram/Gmail e Linear/Chats; estado em memória por dono. | Testes A/B de processamento e nenhuma chamada externa cruzada; checks gerais passam. Ainda sem novos usuários ou deploy parcial. |
| **PR 5 — contrato e corte** | Migration final 0009, runner com UUID explícito, remoção de nulabilidade/coluna `milagre.id` e constraints antigas, snapshots; substituir fixture final provisória pelas migrations reais nos testes. Runbook e testes completos de legado/staging. Atualizar avisos de README/CONTEXT com estado real da liberação. | Ensaio de corte/rollback, todas as matrizes cobertas e três checks verdes. Migração e instalação/publicação coordenadas com aprovação operacional. Entrada de terceiros só com dependência da Frente 2 satisfeita. |

Desenvolver como PRs empilhados sobre uma branch de integração que não publica. Cada PR compila e executa seus testes sobre o anterior; a fixture descartável de schema final permite testar as novas chaves antes do contrato de produção. Ao integrar PR 5, remover essa fixture para que a prova final use exclusivamente as migrations reais. Não manter APIs sem dono como ponte de compatibilidade.

**Merge não equivale a liberação:** `.github/workflows` publica automaticamente pushes em `main` quando `DECIDAS_DOMINIO` está definido. Não integrar PRs 2–4 isolados na `main` de produção. Preparar toda a série, conter a publicação pelo mecanismo de aprovação/pausa operacional escolhido e manter janela de manutenção até backfill + código final instalados. O PR 1 é a única expansão compatível com código antigo; a migration final torna esse código incompatível. A aprovação deste plano não autoriza executar esse corte agora.

## Riscos e medidas

| Risco | Mitigação e sinal para parar |
|---|---|
| Consulta global, join/subconsulta ou conflito esquecido | Revisão de todos os `.select/.insert/.update/.delete`, SQL cru, `onConflict` e chamadas no Core/worker/web; testes com A/B no mesmo banco e ID externo igual. Não liberar com caminho não mapeado. |
| Falsa confiança em RLS | Documentar que conexão atual ignora RLS; manter acesso direto negado, credenciais só no servidor confiável. Frente 2 não distribui essa senha. |
| Backfill para pessoa errada | UUID explícito conferido com Auth/sessão, contagens e backup; abortar sem dono ou com evidência de múltiplos donos no legado. |
| Publicação automática ou worker antigo escrevendo | PRs empilhados sem deploy, expansão prévia, manutenção simultânea, launchd suspenso, smoke test de versão final antes da retomada. |
| Token/cursor/cache de A usado por B | Instâncias vinculadas ao dono; Keychain só para dono do Mac; limpar caches na troca de conta/sessão; testes de chamadas externas negativas. |
| Conteúdo de B enviado à IA ou ao Milagre de A | Filtrar antes de compor prompts/contexto, validar IDs do resultado e testar argumentos recebidos pelos doubles. Frente 2 resolve execução/credenciais para terceiros. |
| Locks longos e regressão de índices | Ensaiar migration e planos de consulta em staging; medir volume e duração antes de marcar manutenção. Se não couber, dividir criação de índices/backfill sem relaxar o bloqueio a novos usuários. |
| Rollback perde dados ou duplica envio | Preservar estado e IDs; não voltar a consultas globais após B existir; nunca retentar automaticamente envio/Chat incerto. |

## Evidências desta tarefa

O plano foi exposto no Chat antes de qualquer implementação. Este arquivo detalha etapas, funções, tabelas, migration, testes, riscos e ordem dos PRs. O ADR novo contém contexto, decisão e consequências. Os códigos de saída de `pnpm test`, `pnpm typecheck` e `pnpm check`, executados da raiz, serão registrados na descrição do PR e na resposta final; logs completos ficam no scratch desta tarefa. Nenhuma migration nem teste novo de isolamento é executado neste trabalho documental.
