# Decidas

Central pessoal (single-user) que reúne, de várias fontes de mensagens e trabalho, tudo que exige uma ação do usuário, já com opções prontas pra resolver com um toque. Existe porque o usuário tem TDAH e esquece pedidos espalhados em vários canais.

## Language

### Entrada

**Fonte**:
Um canal externo de onde chegam mensagens ou itens de trabalho (ex.: Telegram, e-mail, Slack).
_Avoid_: Integração, canal, entrada

**Conector**:
A ligação autenticada entre o Decidas e uma Fonte, capaz de ler e (quando suportado) agir nela.
_Avoid_: Plugin, adapter, bridge

### Central

**Pendência**:
Algo que exige uma ação do usuário, detectado numa Fonte. É sempre um Pedido ou uma Decisão; o que só menciona o usuário sem exigir ação não é Pendência.
_Avoid_: Item, task, tarefa, demanda, notificação

**Pedido**:
Pendência em que alguém espera que o usuário faça ou entregue algo ("me manda o relatório"). Inclui Promessas e as issues do Linear atribuídas a ele que ninguém começou.
_Avoid_: Request, solicitação

**Promessa**:
Pedido que nasce de algo que o próprio usuário se comprometeu a fazer ("te mando amanhã"), mesmo sem pedido explícito do outro lado.
_Avoid_: Compromisso, follow-up

**Decisão**:
Pendência em que alguém espera que o usuário escolha entre alternativas ("vamos com A ou B?").
_Avoid_: Escolha, aprovação

**Cobrança**:
Nova mensagem sobre uma Pendência já existente ("e aí, conseguiu?"); não cria Pendência nova, aumenta a urgência da existente.
_Avoid_: Follow-up, lembrete, ping

**Prazo**:
Momento explícito até quando a Pendência precisa ser resolvida, quando a mensagem diz um ("até sexta").
_Avoid_: Deadline, vencimento

**Pessoa VIP**:
Pessoa marcada pelo usuário cujas Pendências têm prioridade e avisam na hora.
_Avoid_: Contato importante, favorito

**Central**:
A visão única onde o usuário vê e resolve suas Pendências.
_Avoid_: Inbox, dashboard, hub

### Resolução

**Ação Sugerida**:
Uma opção pré-montada pra resolver uma Pendência (responder X, fechar a task, enviar o arquivo), executada na Fonte de origem.
_Avoid_: Opção, quick action, resposta pronta

**Confirmação**:
O toque do usuário que libera uma Ação Sugerida que fala com outra pessoa; Ações que não falam com pessoas e são reversíveis executam sem Confirmação.
_Avoid_: Aprovação, review

**Adiamento**:
Esconder uma Pendência até um momento escolhido, quando ela volta pra Central.
_Avoid_: Snooze, lembrete

**Descarte**:
Marcar que algo detectado não era Pendência; serve também como sinal pra calibrar a detecção.
_Avoid_: Arquivar, ignorar, excluir

**Resolução Suspeita**:
Quando o usuário age sobre uma Pendência fora do Decidas (ex.: responde direto no Telegram); o Decidas pergunta se resolveu em vez de fechar sozinho.
_Avoid_: Auto-close, resolução automática

**Fechamento na Fonte**:
Quando a própria Fonte afirma que acabou (a issue do Linear saiu de "a fazer"); a Pendência fecha sem perguntar.
_Avoid_: Auto-close, sincronização

**Chat**:
Conversa com um agente no Milagre, aberta a partir de uma Pendência pra ajudar a resolvê-la. Abrir um Chat não resolve a Pendência.
_Avoid_: Sessão, agente, bot

**Envio Incerto**:
Quando não dá pra saber se uma resposta saiu na Fonte; a Pendência volta pra Central e o usuário confere, sem reenvio automático.
_Avoid_: Falha de envio, erro de rede

### Acompanhamento

**Resumo**:
A mensagem periódica que o Decidas manda ao usuário com as Pendências abertas e suas Ações Sugeridas.
Mostra só as Pendências do topo e o total restante.
_Avoid_: Digest, notificação, relatório

**Alerta**:
Aviso imediato, fora do horário do Resumo, pra Pendência com Prazo hoje ou de Pessoa VIP.
_Avoid_: Push, notificação urgente

**Varredura Inicial**:
A leitura retroativa de uma Fonte recém-conectada em busca de Pendências antigas.
_Avoid_: Backfill, importação, sync inicial

**Toque**:
Cada vez que o usuário aciona algo na Central ou no Bot, com o que estava na tela naquela hora. Existe mesmo quando o pedido foi recusado ou nem chegou ao servidor.
_Avoid_: Clique, evento, log

**Histórico de ações**:
A tela que mostra, pra cada Toque, por onde ele passou (Tela, Servidor, Banco, Mac, Fonte), onde parou e por quê.
_Avoid_: Debug, auditoria, Registro

### Memória

**Registro**:
O histórico escrito automaticamente no Obsidian, por Pessoa e por dia, do que o usuário decidiu, entregou ou prometeu ao resolver Pendências. O usuário não mantém nem organiza o Registro.
_Avoid_: Segundo cérebro, notas, diário, log
