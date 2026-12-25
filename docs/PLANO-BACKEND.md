# Plano do backend para vários usuários

Data: 25/12/2026. Estado: **decisões da entrevista; nenhum código, banco ou segredo foi alterado.** Decisões em [ADR 0010](adr/0010-api-separada-na-cloudflare.md) a [0016](adr/0016-operacao-privacidade-e-beta.md). O ADR 0009 está reservado ao [PR #4](https://github.com/marcosgenesis/decidas/pull/4) (Frente 1, fechado) e não foi reutilizado.

Decomposição para execução: [mapa de oito PRs, dependências e trabalho em paralelo](MAPA-PRS-BACKEND.md), com critérios de aceite e bloqueios de liberação. As decisões abaixo permanecem vigentes.

## Decisões confirmadas

| # | Tema | Decisão | ADR |
|---|---|---|---|
| 1 | Worker | Continua no Mac de cada pessoa; a nuvem guarda e mostra | 0012 |
| 2 | Privacidade | Conteúdo cifrado no Mac; servidores do Quite não leem | 0011 |
| 3 | Beta | 5 a 10 pessoas, só por convite | 0016 |
| 4 | Backend | API separada num Worker, sobre o Postgres do Supabase | 0010 |
| 5 | Chave | Frase de recuperação de 12 palavras; chave no Keychain | 0011 |
| 6 | IA | `claude` da própria pessoa; API key dela como saída | 0013 |
| 7 | Telegram | Conta pessoal, `api_id` nosso no beta | 0015 |
| 8 | Dispositivo | Par de chaves por Mac, revogável; `POST /sincronizar` atômico com `idLote` | 0014 |
| 9 | Versão e tempo | 426 com "só lê"; polling de 30 s com ETag | 0014 |
| 10 | Metadados | Só `usuario_id`, fonte, status, versão, timestamps, tamanho | 0011 |
| 11 | Abuso | Convite + limites por dispositivo e usuário | 0014, 0016 |
| 12 | Fontes | Telegram, Slack, Linear; Gmail em modo Teste | 0015 |
| 13–16 | Operação | Staging + produção, migration aprovada, logs sem conteúdo, beta grátis | 0016 |

## Comparação de backend

Custos aproximados, de memória, a confirmar nos preços vigentes.

| Opção | Prós | Contras | Custo (beta) | Esforço | Quando escolher |
|---|---|---|---|---|---|
| A. Server functions atuais | Já existe | Acopladas às telas, não servem o Mac, assumem servidor que lê | US$ 0–30/mês | Baixo, mas reescreve | Só se o Mac não precisasse de API |
| **B. API separada (escolhida)** | Contrato versionável, revogação simples | Mais um deploy | US$ 25–35/mês | Médio (1–2 sem.) | Beta e produto inicial |
| C. Cloudflare completo | Barato, Durable Object por usuário | Reescreve banco e migrations; lock-in | US$ 5–15/mês | Alto (3+ sem.) | Se tempo real ou custo apertarem |
| D. Supabase puro | Sem servidor nosso, Realtime | RLS não vê blob cifrado; Deno; lock-in | ~US$ 25/mês | Médio | Se o conteúdo não fosse cifrado |
| E. Servidor próprio | Controle total | Operar tudo | US$ 5–20/mês + tempo | Alto | Se sair das plataformas |

## Ordem de construção recomendada

0. Este PR: ADRs e CONTEXT.
1. **Banco:** Frente 1 adaptada, staging e job de migration com aprovação.
2. **API:** pareamento, convite, `/sincronizar`, limites e versão.
3. **Cripto:** chave, frase de 12 palavras, cifra no Mac e Central que decifra no navegador.
4. **Mac:** o worker troca `DATABASE_URL` pela API (a senha do banco sai dos Macs).
5. **Beta:** o dono + 2 pessoas, depois 5 a 10 (Telegram, Slack, Linear).
6. **Depois:** Gmail em Teste, exportar/excluir, diagnóstico e revisão jurídica.

## O que muda no plano do PR #4 (Frente 1)

- `usuario_id` e as FKs compostas continuam, mas o dono vem de `claims.sub` **na API**, e as tabelas guardam blobs cifrados (menos colunas em claro).
- Sai a premissa "o servidor lê tudo" e as server functions que montam a Central no servidor.
- A "Frente 2", que o ADR 0009 deixava em branco, passa a ser esta lista (ordem 2 a 4).
- O backfill do legado muda: os dados atuais precisam ser **cifrados na migração, no Mac, com a chave do dono**.
- `DECIDAS_USUARIO_ID` no worker é substituído pelo pareamento por dispositivo.
- A pausa coordenada e o rollback do plano continuam, e valem também para o corte da cifra.

## O que ficou em aberto

- Resposta por escrito da Anthropic sobre `claude -p` no Mac do usuário (ADR 0013).
- Limite de 24h de bots conectados ao Telegram: não confirmado (ADR 0015).
- Se blobs cifrados contam como "armazenar" para a avaliação anual do Google (ADR 0015).
- Revisão jurídica da política de privacidade e da LGPD (ADR 0016).
- Revisão da cifra e do fluxo de frase por alguém de segurança.
- Preços reais de Supabase e Cloudflare; custo medido por usuário após 30 dias.
- Nome e domínio finais (Quite / `tudoquite`); ADRs e CONTEXT ainda usam Decidas.
- Relação entre o plano antigo de migrations e o job de migration novo.
