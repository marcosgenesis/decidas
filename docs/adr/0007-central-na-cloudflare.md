# Central publicada na Cloudflare; leitura e envio continuam no Mac

A Central roda também em https://decidas.app/inicio (Cloudflare Workers), para abrir do celular ou com o Mac fechado. O worker continua no Mac (ADR 0001): ele usa a assinatura do Claude e as sessões guardadas no Keychain. Os dois lados se falam só pelo Supabase, então com o Mac dormindo dá pra ver e resolver Pendências, mas nada novo chega e as Respostas só saem quando ele acorda.

Alternativa descartada: túnel da Cloudflare até o Mac. Não tiraria nenhum segredo da máquina, mas o site cairia junto com ela.

Consequências:

- A senha do banco (no Hyperdrive) e as chaves do login ficam na Cloudflare. Tokens de Telegram, Gmail e Slack nunca: conectar, reconectar ou remover contas e testar o Bot só dá na Central do Mac.
- O que muda entre os dois lugares fica em `plataforma.server.ts` (Mac) e `plataforma-nuvem.server.ts`; o build troca um pelo outro (`DECIDAS_ALVO=nuvem`).
- Na Cloudflare o relógio é UTC. "Hoje", "9h" e "sexta" seguem o fuso do usuário em `packages/core/src/fuso.ts`.
- Push na `main` publica sozinho pelo GitHub Actions, depois dos testes. A chave da Cloudflare fica no ambiente `producao`, que só a `main` usa; as do login e a senha do banco não passam pelo GitHub. `pnpm publicar` faz o mesmo à mão, e é ele que atualiza as chaves do login.
- A publicação não roda migrations nem atualiza o Mac: mudança no banco vai antes do push, e o worker continua no `pnpm instalar`.

> Para vários usuários, qualificado pelo ADR 0010 e pelo [PLANO-BACKEND](../PLANO-BACKEND.md).
