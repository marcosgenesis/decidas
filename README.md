# <img src="apps/web/public/decidas-avatar.svg" alt="" width="40" align="absmiddle"> Decidas

Uma central pessoal que lê suas mensagens no Telegram, Gmail e Slack (e suas issues do Linear), separa o que espera uma ação sua e mostra **uma coisa por vez**, com respostas prontas.

Feito por alguém com TDAH que perdia pedidos espalhados em vários canais.

![A Central no modo Foco](docs/imagens/central.png)

<img src="docs/imagens/celular.png" alt="A Central no celular" width="280">

*Dados de demonstração.*

## O que faz

- **Acha pedidos, decisões e promessas** nas suas conversas ("me manda o relatório?", "vamos com A ou B?", "te mando amanhã") e junta as cobranças na mesma pendência.
- **Resolve com um toque:** responder, adiar, "já fiz" ou descartar. A resposta sai como você, na conversa de origem, 10 segundos depois, com tempo de desfazer.
- **Resumos no Telegram** às 9h, 13h e 17h30 em dias úteis, e alerta na hora para prazos de hoje e pessoas VIP.
- **Não reenvia na dúvida:** se não dá pra saber se a resposta saiu, a pendência volta pra você conferir.
- **Histórico de ações:** cada toque seu, por onde passou e onde parou, mesmo os que foram recusados ou nem chegaram ao servidor. `pnpm acao` mostra o mesmo no terminal.

## Antes de usar

- É feito pra **uma pessoa só**, com tudo nas suas próprias contas. Não é um serviço.
- O worker roda **só no macOS** (launchd e Keychain) e precisa do Mac ligado.
- A triagem usa o [Claude Code](https://claude.com/claude-code) com a **sua assinatura**. As mensagens que passam no pré-filtro são enviadas ao Claude.
- O Telegram é lido **com a sua conta**, não com um bot. A sessão dá acesso total a ela e fica só no Keychain. Uso fora do padrão pode levar o Telegram a limitar a conta.
- O texto completo das mensagens fica no banco só enquanto espera a triagem. Depois ficam o título, um trecho curto, os rascunhos e as respostas que você escreveu, inclusive as que não saíram.
- Telas e prompts são em português, e o fuso é fixo em São Paulo (`packages/core/src/fuso.ts`).

## Ver funcionando

Sem conta nenhuma, com dados de demonstração. Precisa de Node 26 e pnpm:

```bash
pnpm install
pnpm dev:web
```

Abra http://localhost:3000/inicio. Na raiz fica a página de apresentação.

## Instalar

### 1. Banco e login

1. Crie um projeto no [Supabase](https://supabase.com) e copie `.env.example` para `.env`, preenchendo os valores.
2. No Supabase, ative o login com Google e libere `http://localhost:3000/**` nas URLs de retorno.
3. Crie as tabelas:

```bash
pnpm --filter @decidas/core db:migrate
```

Só os e-mails em `DECIDAS_EMAIL_PERMITIDO` entram.

### 2. Telegram

Crie um app em [my.telegram.org](https://my.telegram.org), guarde as credenciais no Keychain e conecte por QR code:

```bash
pnpm --filter @decidas/worker segredo telegram.api_id
pnpm --filter @decidas/worker segredo telegram.api_hash
pnpm --filter @decidas/worker telegram:login      # http://127.0.0.1:47812
pnpm --filter @decidas/worker telegram:criar-bot  # bot dos Resumos
```

### 3. Gmail (opcional)

No Google Cloud, ative a Gmail API e crie um cliente OAuth do tipo "App para computador". Baixe o JSON e rode:

```bash
pnpm --filter @decidas/worker segredo gmail.oauth_cliente < client_secret.json
pnpm --filter @decidas/worker gmail:login         # http://127.0.0.1:47814
```

Com o app em modo Teste, o Google derruba o acesso a cada 7 dias.

### 4. Deixar rodando

Com o `claude` instalado e logado na sua assinatura:

```bash
pnpm instalar      # worker e Central sobem junto com o Mac
pnpm desinstalar
```

O Slack se conecta pela própria Central, em **Conectores › Adicionar workspace**.

Pra ler o Linear e abrir um agente a partir de uma pendência, conecte o Linear no [Milagre](https://milagre.dev) e ligue **Conectores › Usar o Milagre**. O app precisa estar aberto no Mac.

### App do Mac (em construção)

Um app de barra de menus que leva o worker dentro, sem Terminal nem Node instalado. Ainda usa um backend de teste pra ligar à conta; o passo a passo está em [`docs/INSTALAR-MAC.md`](docs/INSTALAR-MAC.md) e o que falta em [`docs/APP-DO-MAC.md`](docs/APP-DO-MAC.md).

```bash
sh scripts/build-dmg.sh   # apps/mac/out/Decidas-<versão>-<arch>.dmg, sem assinatura
```

<img src="docs/imagens/mac/05-menu-lendo.png" alt="Menu do Decidas na barra, lendo" width="320">

### 5. Abrir do celular (opcional)

Publica a Central na Cloudflare; a leitura e o envio continuam no Mac. Precisa de um domínio seu na Cloudflare, em `DECIDAS_DOMINIO`, e de `https://seu-dominio/auth/callback` nas URLs de retorno do Supabase:

```bash
pnpm --filter web exec wrangler login --use-keyring
pnpm publicar
```

Pra publicar sozinho a cada push na `main`, crie no GitHub a variável `DECIDAS_DOMINIO` e o ambiente `producao` com os segredos `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` e `DECIDAS_HYPERDRIVE_ID` (o conteúdo de `apps/web/cloudflare/hyperdrive-id`). Faça a primeira publicação do Mac: é ela que cria a conexão com o banco e guarda as chaves do login na Cloudflare.

## Como é por dentro

| Pasta | Papel |
|---|---|
| `apps/web` | A Central (TanStack Start) |
| `apps/worker` | Lê as fontes, faz a triagem, envia respostas e cuida do bot |
| `apps/mac` | App da barra de menus que supervisiona o worker (Electron) |
| `packages/core` | Banco, regras e prompts |

O vocabulário está em [`CONTEXT.md`](CONTEXT.md), as decisões em [`docs/adr`](docs/adr) e o plano em [`docs/PLANO.md`](docs/PLANO.md).

```bash
pnpm test
pnpm typecheck
pnpm check
```

## Licença

[MIT](LICENSE). Os tokens visuais vêm do AlignUI ([avisos](AVISOS-DE-TERCEIROS.md)).
