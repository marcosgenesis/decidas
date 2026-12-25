# O backend é uma API separada num Worker da Cloudflare, sobre o Postgres do Supabase

Estado: **decidido na entrevista de 25/12/2026**; ainda não implementado. Ver [PLANO-BACKEND](../PLANO-BACKEND.md).

Para atender outras pessoas, o Mac de cada uma e a Central no navegador passam a falar com **uma API própria** (um Worker da Cloudflare), e não mais direto com o banco nem por server functions acopladas às telas. O Postgres do Supabase continua sendo o banco (ADR 0003), mas só a API fala com ele: a senha do banco deixa de ir para os Macs (hoje o worker usa `DATABASE_URL`).

A API não lê conteúdo (ADR 0011). Ela autentica, aplica limites, grava blobs cifrados com `usuario_id` e serve as listas.

Alternativas descartadas (comparação completa no plano):

- **Manter as server functions:** acopladas às telas, não servem o app do Mac, e foram escritas para um servidor que lê tudo.
- **Cloudflare completo (D1/Durable Objects/Queues):** barato e perto do usuário, mas reescreve migrations e dados e prende na plataforma. Fica como caminho futuro: os dados são blobs com `usuario_id`, então a mudança é possível.
- **Supabase puro (RLS + Edge Functions + Realtime):** o RLS não enxerga conteúdo cifrado e protegeria pouco; Edge Functions em Deno e lock-in.
- **Servidor próprio:** operar e atualizar fica com a gente, o oposto do ADR 0001.

Consequências:

- Mais um deploy. A publicação ganha um passo de migration com aprovação (ADR 0016).
- Cada consulta ainda custa ~170 ms até o Supabase; a API fica na mesma região (us-west-2), como a Central já faz.
- O isolamento por `usuario_id` do plano da Frente 1 continua valendo, agora aplicado só na API.
