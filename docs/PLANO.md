# Plano de implementação — Decidas (MVP)

Vocabulário em [`CONTEXT.md`](../CONTEXT.md). Decisões em [`docs/adr/`](./adr/).

## Arquitetura

```mermaid
flowchart LR
  subgraph Mac
    W[worker<br/>launchd]
    A[web<br/>TanStack Start<br/>127.0.0.1]
    C[claude -p<br/>assinatura]
    K[(Keychain)]
  end
  TG[Telegram<br/>MTProto] <--> W
  GM[Gmail API] <--> W
  BOT[Bot Telegram<br/>Resumo/Alerta] <--> W
  W --> C
  W --> K
  W <--> DB[(Supabase<br/>Postgres + Auth)]
  A <--> DB
  N[Central em decidas.app<br/>Cloudflare, ADR 0007] <--> DB
  A -->|executar Ação| W
```

**Monorepo (pnpm + TypeScript)**

| Pacote | Papel |
|---|---|
| `apps/web` | TanStack Start: Central, login Google, telas de Fontes e Pessoas VIP |
| `apps/worker` | Processo Node sempre ligado: Conectores, fila de triagem, executor de Ações, agendador de Resumos |
| `packages/core` | Schema Drizzle, tipos de domínio, prompts e JSON Schemas da triagem, regras de prioridade |

**Bibliotecas propostas**
- Telegram (conta): GramJS (`telegram`) — MTProto, sessão guardada no Keychain.
- Bot de Resumo: grammY, aceitando só o chat ID do usuário.
- Gmail: `googleapis`, polling via `history.list` a cada 1–2 min (push exige endpoint público, inviável no Mac). Escopos `gmail.modify` + `gmail.send`, app OAuth em modo teste.
- Keychain: `@napi-rs/keyring`.
- Banco: Supabase (Postgres) + Drizzle; worker e web usam a service key só no servidor; RLS ligado, sem acesso anônimo.
- Login: Supabase Auth com Google, cadastro desligado, allowlist do seu e-mail.
- IA: subprocesso `claude -p --output-format json --json-schema <schema>` em diretório vazio, sem ferramentas, `--permission-mode dontAsk`.

## Modelo de dados (primeiro corte)

| Tabela | Conteúdo |
|---|---|
| `conector` | tipo (telegram/gmail), status, cursor de leitura (último update/historyId), última sincronização |
| `mensagem_vista` | id externo + fonte, hash; só para deduplicar — **sem corpo** |
| `pendencia` | tipo (pedido/decisao/promessa), status (aberta/adiada/suspeita/feita/descartada), título curto, trecho de origem, link/ids pra Fonte, pessoa, prazo, adiada_ate, contagem de cobranças, criada_em |
| `acao_sugerida` | pendência, tipo (responder/adiar/feito/descartar), rascunho, precisa_confirmacao, status (proposta/confirmada/executada/falhou) |
| `pessoa` | nome, VIP, e-mails, @/ids do Telegram |
| `evento` | log append-only (detectada, cobrança, ação executada, descarte…) — histórico e calibração |
| `resumo_envio` | horário previsto, enviado_em, pendências incluídas |
| `fila_triagem` | lote pendente (ids de mensagens + contexto mínimo), tentativas, aguardando_reset_ate |

## Pipeline de triagem

1. **Captura**: Conector recebe mensagem → grava `mensagem_vista` → enfileira.
2. **Pré-filtro (sem IA)**: descarta grupos sem menção/reply ao usuário, grupos ignorados, newsletters/no-reply/`List-Unsubscribe`, mensagens do próprio usuário sem verbo de compromisso.
3. **Lote a cada 10 min** (VIP: imediato): uma chamada `claude -p` com as mensagens + Pendências abertas das mesmas conversas. Saída validada por JSON Schema: `novas[]` (tipo, título, prazo, trecho), `cobrancas[]` (id da Pendência existente), `resolucoes_suspeitas[]`, `rascunhos[]`.
4. **Persistência** e Alerta se Prazo hoje ou Pessoa VIP.
5. **Limite da assinatura**: erro de rate limit → `aguardando_reset_ate`; Resumo avisa "triagem pausada".

Rascunhos de resposta usam como exemplo de estilo as últimas mensagens enviadas pelo usuário àquela pessoa (lidas na hora da Fonte, não armazenadas).

## Fases

### Fase 0 — Spikes de risco (antes de qualquer tela)
- [ ] `claude -p` com assinatura: saída via `--json-schema`, latência e consumo de um lote de ~30 mensagens; descobrir como isolar `~/.claude` (CLAUDE.md, hooks, skills, MCP) da chamada.
- [ ] GramJS: login da conta, listar DMs e menções em grupos, enviar uma resposta.
- [ ] Gmail OAuth em modo teste: ler `history.list`, enviar resposta no mesmo thread.
- **Saída**: nota curta em `docs/spikes.md`; ajustar ADRs se algo cair.

### Fase 1 — Fundação
- [ ] Monorepo, lint, typecheck, testes (Vitest).
- [ ] Projeto Supabase, schema Drizzle + migrations, RLS.
- [ ] Login Google com allowlist; Central vazia protegida.
- [x] Worker com plist do launchd (KeepAlive, sobe no login), logs em ~/Library/Logs/decidas/worker.log. Health check visível na Central fica para depois.
- [ ] Segredos no Keychain.

### Fase 2 — Telegram → Pendências (somente leitura)
- [x] Conector Telegram com cursor e recuperação após o Mac dormir (polling por chat a cada 60s; Varredura Inicial de 14 dias ignora o que veio antes da sua última resposta no chat; canais e "Mensagens salvas" ficam de fora).
- [x] Pré-filtro + fila + triagem em lote (VIP → fila prioritária; Pendência ligada à Pessoa pelo contato).
- [ ] Central lista Pendências ordenadas (Prazo > Cobrança > VIP > idade).
- UI escolhida no protótipo (design `central-foco` no Paradise): modo **Foco** (uma Pendência por vez, atalhos ⏎/A/F/D/1–3) com **trilho** lateral de ícones (Foco, Adiadas, Resolvidas, VIP, sync, configurações). Design system **AlignUI** (componentes do starter `alignui-nextjs-typescript-starter`, Tailwind + Radix) com ícones **Hugeicons** (`@hugeicons/core-free-icons`, estilo stroke rounded) no lugar do Remix Icon.
- **Marco**: você já vê o que esqueceu no Telegram.

### Fase 3 — Resolver
- [x] Ações: Responder (com Confirmação), Adiar, Descartar, Marcar como feito. Resposta sai pelo worker após os 10s de Desfazer, em reply à mensagem de origem e em texto puro; sem conexão re-tenta por 15 min; erro definitivo ou envio incerto devolve a Pendência à fila com o motivo e o texto no cartão (ADR 0006).
- [ ] Cobranças anexadas à Pendência existente.
- [ ] Resolução Suspeita quando você responde fora do Decidas.

### Fase 4 — Bot: Resumo e Alertas
- [x] Bot grammY preso ao seu chat ID (criado pelo script `telegram:criar-bot`; token no Keychain).
- [x] Resumo 9h/13h/17h30 dias úteis (top 3 + total), atrasado até 3h se o Mac dormiu; fila vazia não manda nada. `/resumo` mostra na hora.
- [x] Botões inline = Ações Sugeridas (Responder com rascunho, Já fiz, Amanhã, Descartar, Desfazer); Alerta imediato para Prazo hoje/VIP, nunca entre 22h e 8h.

### Fase 5 — Gmail
- [x] Conector Gmail (leitura + resposta no thread). OAuth Desktop com PKCE (`gmail:login`), escopos gmail.readonly + gmail.send; app publicado (não verificado) para o token não expirar em 7 dias. Varredura por busca, depois users.history.list a cada 2 min.
- [x] Pré-filtro de e-mail automático (categorias do Gmail, List-Unsubscribe, Auto-Submitted, Precedence, remetentes no-reply/notificações).

### Fase 6 — Acabamento
- [x] Varredura Inicial de 14 dias ao conectar uma Fonte.
- [x] Tela "Pessoas e conversas" (`/pessoas`): VIPs e conversas silenciadas, em abas.
- [x] "Marcar como VIP" e "Silenciar esta conversa" no cartão (menu ⋯) e no Bot.
- [x] Descartes como exemplos negativos no prompt de triagem (últimos 15).

### Fase 7 — Slack (vários workspaces)
- [x] Um app interno por workspace, criado pelo manifest, em Socket Mode e com token de usuário (ADR 0005). Conecta pela Central (Conectores › Adicionar workspace); os tokens vão só pro Keychain.
- [x] Entram na triagem: DMs e grupos de DM, menções em canais e respostas em threads de que você participou.
- [x] Varredura Inicial de 14 dias: histórico das DMs, busca das menções e threads em que você escreveu.
- [x] Resposta no mesmo thread (ou na DM), como você. Cartão mostra o workspace e abre a mensagem no Slack.
- [x] Tela Conectores (variante A · Lista): estado de cada Fonte e workspace, Pendências em 7 dias, Sincronizar agora, Pausar/Retomar, Remover e Trocar tokens do workspace, teste do Bot. A Central só pede; o worker obedece. O estado tem uma linha por conta na tabela `conector`, e só `central/estado-conector.ts` mexe nela.
- [x] Nada se perde com o Mac dormindo, o worker parado ou o banco fora do ar: o ponto de leitura (`lido_ate`) só avança junto com as mensagens gravadas. No Slack, o tempo real é conferido por uma leitura a cada 30 min e a cada reconexão. Depois de mais de 1 h sem ler, o que você já respondeu por fora é ignorado, como na Varredura Inicial. Token ou login expirado: o Bot avisa uma vez.
- Jira e Obsidian ficaram de fora por decisão do usuário (21/12/2026).

### Fase 8 — Milagre (opcional)
- [x] "Usar o Milagre" em Conectores, desligado por padrão, pela CLI que vem no app (ADR 0008).
- [x] Linear como Fonte: issue sua que ninguém começou vira Pendência e fecha quando sai de "a fazer". Vários workspaces, lidos a cada 5 min, sem guardar token.
- [x] "Abrir no Milagre" em cada Pendência: o worker abre um Chat com o contexto e a Central mostra o link.

## Riscos abertos
- Limites da assinatura podem não aguentar o volume → medir na Fase 0; plano B é triar só DMs.
- Qualidade da detecção (falsos positivos) → Descarte + log de eventos para ajustar o prompt.
- Sessão do Telegram é acesso total à conta → só Keychain, nunca em log ou no Supabase.
