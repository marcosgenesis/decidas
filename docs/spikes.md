# Spikes (Fase 0)

## 0.1 — `claude -p` com a assinatura (2026-12-21) ✅

Comando (rodado num diretório vazio):

```
claude -p "Faça a triagem deste lote (JSON na entrada)." \
  --system-prompt "<prompt de triagem>" --json-schema "<schema>" --output-format json \
  --tools "" --strict-mcp-config --disable-slash-commands --setting-sources "" \
  --no-session-persistence --model sonnet  < lote.json
```

- **Isolamento**: `--tools ""`, `--strict-mcp-config`, `--disable-slash-commands`, `--setting-sources ""` e `--no-session-persistence` deixam a chamada limpa (sem CLAUDE.md, hooks, skills, MCP do usuário) **sem** `--bare`, que ignoraria o login da assinatura.
- **Resultado**: lote de 8 mensagens → 5 Pendências novas (2 Pedidos, 2 Decisões, 1 Promessa), 1 Cobrança ligada à Pendência aberta, e descartou corretamente fatura automática e mensagem social de grupo. Prazos relativos ("até quarta", "amanhã") resolvidos para datas ISO.
- **Custo/latência**: ~8 s por lote; `total_cost_usd` estimado 0,026 (não é cobrado na assinatura, mas indica consumo de limite). ~3k tokens de entrada em cache + ~1,4k de saída.
- **Achados para o prompt**: rascunhos às vezes dizem "segue em anexo" (anexo não existe no MVP: proibir); o modelo detectou que "terça (23)" não batia com o calendário — manter a data de referência no lote.
- `structured_output` vem no JSON de saída; checar `is_error` antes de usar.

Exemplo de entrada/schema/prompt: `packages/core/src/triagem/`.

## 0.2 — GramJS (Telegram) ✅ 2026-12-21

- App "Decidas" criado em my.telegram.org (Desktop). `api_id`/`api_hash` no Keychain.
- Login por **QR code** (`pnpm --filter @decidas/worker telegram:login`): página local em 127.0.0.1:47812; escaneia em Configurações › Dispositivos. Sem número de telefone nem código SMS; senha 2FA (se houver) digitada só na página local.
- `telegram@2.26.22` roda no Node 26 com type-stripping (import ESM de `telegram`, `telegram/sessions/index.js`, `telegram/extensions/Logger.js`).
- StringSession (~370 chars) salva em `telegram.sessao`; reconectar com ela → `checkAuthorization() = true`, `getDialogs` ok.
- Builds opcionais do ws (`bufferutil`, `utf-8-validate`) desligados em `allowBuilds`.

## 0.3 — Gmail OAuth ✅ 2026-12-21

- Gmail API ativada no projeto `decidas`; escopos gmail.readonly + gmail.send declarados.
- Cliente OAuth "App para computador" (PKCE, redirect loopback 127.0.0.1:47814); id/secret no Keychain (`gmail.oauth_cliente`), refresh token em `gmail.refresh_token`.
- Modo Teste expira o refresh token em 7 dias → app publicado "Em produção" sem verificação (uso pessoal; tela "app não verificado"). Exigiu página inicial e política de privacidade públicas: `docs/publico/*.txt`, servidas do bucket público `publico` no Supabase.
- Limite por minuto da API aparece ao ler ~250 e-mails seguidos: recuo exponencial no cliente.
- Varredura de 14 dias: 253 e-mails, 209 automáticos; depois do ajuste de `no_reply`, só ~6 vão à triagem.
