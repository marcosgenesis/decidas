# App do Mac em Electron, com o worker num Node 26 embutido

Status: aceito em 24/12/2026.

Hoje o worker roda pelo launchd a partir do repositório (ADR 0001): precisa de Node no PATH, de `.env` e de `pnpm instalar`. Para quem não programa, o Decidas tem que chegar como um app de barra de menus, instalado por um `.dmg`, que leva o worker dentro e cuida dele. O app não tem ícone no Dock e segue o design `app-do-mac` (instalador, "Posso ler deste Mac?" e menu na barra).

Decisão: o app é feito em **Electron**, em TypeScript, em `apps/mac`. O worker roda em **outro processo**, num binário oficial do **Node 26** que vai dentro do app, e não no Node do Electron (hoje o Node 24). O app supervisiona esse processo: pinga, reinicia com backoff e encerra limpo.

## Opções comparadas

| | Electron | Tauri | Swift + Node como subprocesso |
|---|---|---|---|
| Linguagem do app | TypeScript (a do repo) | Rust + TS na tela | Swift + TS na tela |
| Menu igual ao design | HTML do design numa janela sem moldura presa ao ícone | Igual ao Electron, via WebView do sistema | Reescrever em SwiftUI ou montar um WKWebView com ponte própria |
| Testar com `pnpm test` | Supervisor, ligação e detecção em TS puro, com Vitest | Lógica em Rust fica fora do Vitest | Lógica em Swift fica fora do Vitest |
| Node pro worker | Precisa embutir o Node 26 (o do Electron é 24) | Precisa embutir (sidecar) | Precisa embutir |
| Tamanho do app (arm64) | ~260 MB do Electron + ~120–150 MB do Node ≈ **400 MB**; `.dmg` ≈ **150 MB** | ~10 MB + Node ≈ **140 MB**; `.dmg` ≈ **50 MB** | ~3 MB + Node ≈ **130 MB**; `.dmg` ≈ **45 MB** |
| Memória em uso | ~80–120 MB a mais (Chromium), menos se a janela do menu for destruída ao fechar | ~30 MB | ~20 MB |
| Módulo nativo (`@napi-rs/keyring`) | N-API: o mesmo `.node` serve em qualquer Node; fica fora do `asar` e é assinado junto | Igual (roda no Node do sidecar) | Igual |
| Assinatura Developer ID e notarização | `@electron/osx-sign` e `@electron/notarize` assinam o app e cada binário de dentro (Node, `.node`) com runtime endurecido | Assinatura nativa do bundle; o sidecar Node pede a mesma configuração à mão | `codesign` e `notarytool` direto; o Node também à mão |
| Atualização automática | `electron-updater` com GitHub Releases (repo público); exige assinatura | Plugin updater com chave própria; exige assinatura | Sparkle com chave EdDSA; exige assinatura |
| Abrir junto com o Mac | `app.setLoginItemSettings` (usa `SMAppService` no macOS 13+) | Plugin autostart | `SMAppService` direto |
| Ferramentas nesta máquina | Node e pnpm, que o repo já usa | Falta o Rust | Xcode já instalado |

Os tamanhos das outras opções são estimativas a partir do Node 26 (148 MB) e do Electron 45. O do Electron foi medido no primeiro build (0.1, arm64): app com 398 MB e `.dmg` com 158 MB.

## Por que Electron

- Uma linguagem só. O supervisor, a ligação à conta e a detecção do Claude Code são TypeScript testado pelo mesmo `pnpm test`, com o worker falso. Em Tauri ou Swift, a parte mais delicada (reiniciar, pausar, nunca dois workers) ficaria numa linguagem que o repo não testa.
- O design é HTML e vira a tela do menu quase sem tradução.
- Assinatura, notarização e atualização são o caminho mais trilhado no macOS. O app tem binários de fora dentro dele (Node, `.node`), e as ferramentas do Electron já assinam cada um.

O custo aceito é o tamanho: cerca de 150 MB pra baixar e 400 MB instalado, quase três vezes o das outras opções. Para um app que se instala uma vez e se atualiza aos poucos, o custo é aceitável. Se pesar, a saída é tirar o Node embutido (abaixo), não trocar de tecnologia.

## Por que um Node 26 embutido, e não o do Electron

O worker é testado e roda hoje no Node 26 (`node src/index.ts`). Rodar no Node 24 do Electron (`utilityProcess` ou `ELECTRON_RUN_AS_NODE`) economizaria cerca de 50 MB no `.dmg`, mas o worker passaria a rodar numa versão diferente da que os testes cobrem. Quando o Electron trouxer um Node que alcance o do repo, ou quando os testes rodarem nas duas versões, dá pra trocar sem mexer no supervisor: ele só recebe o caminho do executável.

O app nunca usa o Node do sistema. Um app aberto pelo Finder não herda o PATH do Terminal, e quem instala pelo `.dmg` pode nem ter Node.

## Consequências

- `apps/mac` entra no monorepo com Electron e esbuild. O worker é empacotado num arquivo só, junto com o `.node` do keyring, sem `node_modules` do pnpm dentro do app.
- O `.dmg` local sai sem assinatura (`scripts/build-dmg.sh`). Assinatura, notarização e atualização ficam desligadas por variável de ambiente. A conta Apple Developer existe; assinar e notarizar são a próxima etapa, assim que o certificado Developer ID Application estiver neste Mac.
- Nunca dois workers lendo ao mesmo tempo: o worker pega uma trava de arquivo ao subir, e o app recusa iniciar o seu enquanto o do launchd (`com.decidas.worker`) estiver carregado. Desligar o do launchd fica em `docs/MIGRAR-DO-LAUNCHD.md` e só acontece com a confirmação do usuário.
- A IA continua pelo `claude` instalado pelo usuário (ADR 0004). O app só confere se ele existe e se está logado (`claude auth status`, exit 0 = logado). Nunca lê nem guarda credencial do Claude, e o login é sempre pelo fluxo da Anthropic. O Triador segue trocável.
- A ligação à conta usa uma credencial por Mac no Keychain. Enquanto o backend multiusuário não é decidido, o app fala com um backend falso e o endpoint real fica marcado como TODO.
- O Decidas segue com dois jeitos de rodar até a migração: o app ou o launchd, nunca os dois.

## Alternativas descartadas

- **Tauri**: é o app menor e tem assinatura nativa. Mas traz Rust pro repo e ainda precisa do mesmo Node embutido, então a vantagem de tamanho diminui. A lógica do supervisor sairia do Vitest.
- **Swift + Node**: é o app mais leve e mais "de Mac". Exige reescrever o design em SwiftUI ou fazer uma ponte própria entre Swift e a WebView, e a lógica em Swift fica sem testes no `pnpm test`. Vale reconsiderar se o tamanho virar problema real para quem instala.
