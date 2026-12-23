# Central publicada na Cloudflare; leitura e envio continuam no Mac

A Central roda também em https://decidas.app (Cloudflare Workers), para abrir do celular ou com o Mac fechado. O worker continua no Mac (ADR 0001): ele usa a assinatura do Claude e as sessões guardadas no Keychain. Os dois lados se falam só pelo Supabase, então com o Mac dormindo dá pra ver e resolver Pendências, mas nada novo chega e as Respostas só saem quando ele acorda.

Alternativa descartada: túnel da Cloudflare até o Mac. Não tiraria nenhum segredo da máquina, mas o site cairia junto com ela.

Consequências:

- A senha do banco (no Hyperdrive) e as chaves do login ficam na Cloudflare. Tokens de Telegram, Gmail e Slack nunca: conectar, reconectar ou remover contas e testar o Bot só dá na Central do Mac.
- O que muda entre os dois lugares fica em `plataforma.server.ts` (Mac) e `plataforma-nuvem.server.ts`; o build troca um pelo outro (`DECIDAS_ALVO=nuvem`).
- Na Cloudflare o relógio é UTC. "Hoje", "9h" e "sexta" seguem o fuso do usuário em `packages/core/src/fuso.ts`.
- Publicar é manual: `pnpm publicar`.
