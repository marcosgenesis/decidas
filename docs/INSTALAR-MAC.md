# App do Mac: gerar, testar e (no futuro) assinar

O app do Decidas mora na barra de menus, sem ícone no Dock, e leva o worker dentro dele, rodando num Node 26 próprio. Ele não usa o Node do sistema. A escolha da tecnologia está em [ADR 0009](adr/0009-app-do-mac-em-electron.md).

> **Estado atual (0.1):** o backend multiusuário ainda não existe. A ligação à conta usa um **backend falso**, que roda dentro do app. O worker de verdade sobe e sai na hora, com o aviso "Falta conectar ao Decidas", porque não há `DATABASE_URL` no app. Isso é proposital: o app nunca guarda a senha do banco. Pra ver o app "lendo", use o worker falso (abaixo).

## Gerar o .dmg

Precisa de macOS, Node 26 e pnpm. Na raiz do repositório:

```bash
sh scripts/build-dmg.sh
```

Sai em `apps/mac/out/Decidas-<versão>-<arch>.dmg`, **sem assinatura**, só pra testar neste Mac. O script:

1. baixa o binário do Electron, que o `pnpm install` não baixa;
2. baixa o Node 26 oficial de nodejs.org e confere o SHA-256;
3. monta o app (`apps/mac/construir.ts` e `empacotar.ts`) e o `.dmg` com `hdiutil`.

Medido na 0.1 (arm64): app com **398 MB** e `.dmg` com **158 MB**.

| Variável | Padrão | Pra quê |
|---|---|---|
| `DECIDAS_MAC_ARCH` | a deste Mac | `arm64` ou `x64` |
| `DECIDAS_MAC_NODE_VERSAO` | `v26.15.1` | Node que roda o worker |
| `DECIDAS_MAC_ASSINATURA` | vazio | identidade Developer ID; vazio = sem assinatura |
| `DECIDAS_MAC_NOTARIZAR` | `0` | `1` notariza o app e o `.dmg` |
| `DECIDAS_MAC_NOTARIZAR_PERFIL` | `decidas` | perfil do `notarytool` (abaixo) |
| `DECIDAS_MAC_ATUALIZACAO` | `0` | `1` liga a atualização automática |
| `DECIDAS_MAC_ATUALIZACAO_URL` | vazio | feed do Squirrel.Mac |
| `DECIDAS_CENTRAL_URL` | `https://decidas.app/inicio` | onde "Abrir o Decidas" leva |

## Testar o .dmg

1. Abra o `.dmg` e arraste o Decidas pra Aplicativos.
2. Na primeira vez, o macOS barra apps sem assinatura. Abra com o botão direito em **Abrir**, ou em **Ajustes do Sistema › Privacidade e Segurança › Abrir Mesmo Assim**.
3. Abre a janela **"Posso ler deste Mac?"** com o código de conferência. **Continuar no navegador** abre a página do backend falso, que mostra o mesmo código. Compare e toque **Ligar este Mac**.
4. O ícone aparece na barra. Clique nele pra ver o menu.

O que esperar no menu, neste Mac:

- Com o worker antigo do launchd ligado: **Worker antigo encontrado**, em laranja. O app não sobe o worker dele (veja [MIGRAR-DO-LAUNCHD.md](MIGRAR-DO-LAUNCHD.md)).
- Sem o worker antigo: **Falta conectar ao Decidas**, em laranja, até existir backend.

### Ver o app lendo, com o worker falso

O worker falso fala o mesmo protocolo e não lê conta nenhuma, nem o Keychain. Abra o app instalado assim:

```bash
open -n /Applications/Decidas.app \
  --env DECIDAS_MAC_WORKER=falso \
  --env DECIDAS_MAC_LAUNCHD_ROTULO=com.decidas.inexistente \
  --env DECIDAS_MAC_TRAVA=/tmp/decidas-teste/worker.pid
```

As duas últimas linhas servem só pra testar sem desligar o launchd. O app ignora o worker antigo e usa outra trava.

No desenvolvimento, sem empacotar:

```bash
pnpm --filter @decidas/mac preparar   # baixa o Electron uma vez
pnpm --filter @decidas/mac dev:falso
```

Pra salvar as telas em PNG (como as do PR), acrescente `DECIDAS_MAC_CAPTURAS=/uma/pasta`. O app percorre ligação, lendo, ler agora, pausa e queda, e sai sozinho.

### Onde ficam as coisas

| O quê | Onde |
|---|---|
| Logs do app e do worker | `~/Library/Logs/decidas/app.log` e `app-worker.log` |
| Trava do worker (pid) | `~/Library/Application Support/Decidas/worker.pid` |
| Preferências (pausa) | `~/Library/Application Support/Decidas/preferencias.json` |
| Credencial do Mac | Keychain, serviço `decidas-mac`. Com o backend falso, fica só na memória |

## Assinar e notarizar (futuro)

Precisa de uma conta Apple Developer. **Nunca cole senha ou chave em chat, issue ou commit.** Tudo fica no Keychain deste Mac.

1. Instale o certificado **Developer ID Application** no Keychain. Confira o nome com `security find-identity -v -p codesigning`.
2. Guarde a credencial do notarytool uma vez, no Terminal, com o assistente interativo:

   ```bash
   xcrun notarytool store-credentials decidas
   ```

3. Gere:

   ```bash
   DECIDAS_MAC_ASSINATURA="Developer ID Application: Seu Nome (TIME123)" \
   DECIDAS_MAC_NOTARIZAR=1 \
   sh scripts/build-dmg.sh
   ```

O app é assinado com runtime endurecido e os entitlements de `apps/mac/recursos/entitlements.plist`, que o V8 precisa pra rodar o JIT. O Node embutido e o `.node` do Keychain também são assinados. Depois, o `.dmg` é notarizado e grampeado (`stapler`).

### Atualização automática (futuro)

Fica desligada por padrão. Com `DECIDAS_MAC_ATUALIZACAO=1`, o build grava `DECIDAS_MAC_ATUALIZACAO_URL` no app, que passa a consultar o feed do Squirrel.Mac a cada 6 h. Só funciona com o app assinado, e o script recusa sem assinatura. O que falta: escolher onde publicar (GitHub Releases é o caminho natural, o repo é público) e o formato do feed.
