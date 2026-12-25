# App do Mac: como funciona e o que falta

Visão geral do `apps/mac`. A tecnologia está em [ADR 0009](adr/0009-app-do-mac-em-electron.md), o build e os testes em [INSTALAR-MAC.md](INSTALAR-MAC.md) e a troca do launchd em [MIGRAR-DO-LAUNCHD.md](MIGRAR-DO-LAUNCHD.md).

## Peças

| Arquivo | Papel |
|---|---|
| `src/nucleo/supervisor.ts` | Sobe o worker (até 30 s pro primeiro sinal), pinga a cada 10 s, reinicia com backoff (1 s, 2 s, 4 s… até 5 min) e encerra com SIGTERM (SIGKILL depois de 15 s) |
| `src/nucleo/visao.ts` | O que o menu mostra, tirado só do estado real. Sem sinal do worker há 25 s, não fica verde |
| `src/nucleo/ligacao.ts` | Ligar este Mac à conta; credencial no cofre |
| `src/nucleo/backend-falso.ts` | Backend de teste da ligação, com a página do navegador em 127.0.0.1 |
| `src/nucleo/cofre.ts` | Keychain (`@napi-rs/keyring`, serviço `decidas-mac`) ou memória |
| `src/nucleo/claude.ts` | Acha o `claude` e confere o login |
| `src/nucleo/launchd.ts` | Detecta o worker antigo (só lê) |
| `src/principal/` | Electron: ícone na barra, janelas, ciclo de vida |
| `src/ui/` | Telas do design `app-do-mac` |
| `src/teste/worker-falso.ts` | Worker que fala o protocolo sem ler nada |
| `apps/worker/src/canal-app.ts` | O lado do worker: responde ping, obedece pausar, retomar e ler agora |
| `packages/core/src/mac.ts`, `trava.ts` | Protocolo app↔worker e trava contra dois workers |

**Pausar** (o item do menu) para só a leitura das Fontes. A triagem do que já chegou e o envio das Respostas confirmadas continuam. Ao retomar, o worker pede uma leitura a cada conta e busca o que chegou na pausa. A pausa vale para o próximo worker também: se ele cair, sobe já pausado.

**Ler agora** pede uma leitura a cada conta (o mesmo "sincronizar" da Central) e roda um ciclo na hora.

## Ligar este Mac

O fluxo, com o backend falso, já funciona de ponta a ponta:

1. O app pede ao backend um pedido de ligação. Recebe um id, o código de conferência (formato `R7K-Q2M`, sem I, L, O, 0 e 1) e a URL da página de confirmação.
2. A janela **"Posso ler deste Mac?"** mostra o código. **Continuar no navegador** abre a URL, que leva **só o id**. O código nunca vai no link.
3. No navegador, a página mostra o nome do Mac, a conta e o mesmo código pra pessoa **comparar**. **Ligar este Mac** aprova e **Não fui eu** recusa. Abrir a página não aprova nada.
4. O app consulta o pedido a cada 1,5 s. Aprovado, recebe uma credencial só deste Mac e guarda no cofre.

### Requisitos pro backend de verdade

- **Credencial por Mac**: uma por máquina, que não serve pra outro Mac nem dá acesso à conta inteira. Revogável na Central ("Macs ligados").
- **Pedido de vida curta**: código e id valem 10 min e uma vez só. Depois de entregue, a credencial não sai de novo.
- **Aprovação só com sessão**: a página exige o login da conta no navegador. O link sozinho não aprova nada.
- **Formulário protegido**: token por página e checagem de origem (o backend falso já faz os dois).
- **Guarda no Keychain**: a credencial fica só no Keychain do Mac (`decidas-mac` / `credencial-do-mac`), nunca em arquivo ou log.

**TODO(backend)**: os endpoints reais não existem. Quando a arquitetura multiusuário for decidida, o que se espera é algo como:

| Chamada | Quem | Faz |
|---|---|---|
| `POST /api/mac/pedidos` `{ nome }` | app | cria o pedido; devolve `{ id, codigo, expiraEm, urlConfirmacao }` |
| `GET /api/mac/pedidos/:id` | app | `esperando`, `recusado`, `expirado` ou `aprovado` com `{ credencial, conta }` (uma vez) |
| `GET /ligar/:id` | navegador (logado) | página de confirmação com o código |
| `POST /ligar/:id/aprovar` e `/recusar` | navegador (logado) | responde o pedido |
| `DELETE /api/mac/credenciais/atual` | app | desliga este Mac |

A interface do lado do app já existe (`BackendDeLigacao` em `ligacao.ts`). Trocar o falso pelo real é escrever outra implementação dela.

## Claude Code

- **Achar o `claude`**: um app aberto pelo Finder não herda o PATH do Terminal. O app procura onde os instaladores oficiais põem o binário (`~/.local/bin/claude` do instalador nativo, `/opt/homebrew/bin` e `/usr/local/bin` do Homebrew) e, se não achar, pergunta ao shell de login (`zsh -ilc 'command -v claude'`, com timeout de 5 s).
- **Login**: `claude auth status` sai com 0 se logado e 1 se não, segundo a [referência da CLI](https://code.claude.com/docs/en/cli-reference). O app só lê o código de saída. Outro código, ou passar de 10 s, vira "indeterminado", e o app não chuta.
- **Precisa de `USER`**: sem a variável `USER`, o `claude` não acha o próprio login no Keychain e responde "deslogado". O app passa `HOME`, `USER` e `LOGNAME`.
- **Entrar**: o botão roda o `claude auth login --claudeai` oficial, que abre a página da Anthropic no navegador. O app não vê nem guarda nada do login, como pede a [política](https://code.claude.com/docs/en/legal-and-compliance).

### Limites que este PR não contorna

- **Instalar sem Terminal**: a documentação oficial instala pelo Terminal (`curl … | bash`, Homebrew ou npm). O app do Claude para desktop "usa o Claude Code sem o terminal", mas a documentação não diz se ele deixa o `claude` da linha de comando disponível. A janela "Falta o Claude Code" leva à página oficial e avisa que hoje o caminho passa pelo Terminal.
- **Login sem terminal não testado de ponta a ponta**: sem TTY, `claude auth login` abre o navegador e espera. Se a Anthropic pedir pra colar um código ("Paste code here if prompted"), o app não tem onde colar, e não deve intermediar isso. Não testei o login completo pra não deslogar a conta deste Mac.
- **Campo `loggedIn` não documentado**: o JSON de `claude auth status` traz `loggedIn`, mas a documentação só garante o código de saída. O app usa só o código de saída.

## Dependências para o onboarding completo

1. **Pendências criadas pelo próprio Decidas.** O onboarding escolhido (alternativa B) começa com Pendências do Decidas, e hoje elas só nascem de Fontes.
2. **Sinal de vida do worker pra Central.** A Central precisa mostrar "Mac conectado". O app já sabe o estado real (`EstadoWorker`); falta o worker gravar no backend um "visto em" com esse estado.
3. **Conectar Telegram e Gmail sem Terminal.** Hoje o login dessas Fontes é por `pnpm … telegram:login` / `gmail:login` e `segredo`. O botão "Entrar no Telegram" do design depende disso; até lá, o menu mostra "O Telegram precisa de você" com **Abrir o Decidas**.
4. **Backend multiusuário.** O worker do app não tem `DATABASE_URL` (a senha do banco não vai dentro de app distribuído). Sem backend, ele sai com "Falta conectar ao Decidas".

## Decisões abertas

- **Backend**: como o app fala com a nuvem (esperando a entrevista sobre o backend distribuído).
- **Custo de IA**: o app usa o `claude` do próprio usuário, com a assinatura dele, sem modificar o binário e sem tocar em credencial. A [política da Anthropic](https://code.claude.com/docs/en/legal-and-compliance) não permite que terceiros ofereçam login claude.ai nem intermediem uso, mas não impede o usuário de entrar no Claude Code oficial com a própria assinatura. Pra um produto distribuído, vale confirmar com a Anthropic. O Triador continua trocável (`packages/core/src/triagem`) por API key do usuário ou de um provedor.
- **Assinatura e notarização**: a conta Apple Developer existe. Falta o certificado Developer ID Application neste Mac (passo a passo em [INSTALAR-MAC.md](INSTALAR-MAC.md#assinar-e-notarizar)). O script já assina e notariza quando as variáveis estão definidas.
- **Atualização automática**: onde publicar (GitHub Releases é o natural) e o formato do feed. Depende do app assinado.
