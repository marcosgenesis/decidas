# Migrar do worker do launchd para o app do Mac

Hoje o worker roda pelo launchd a partir do repositório (`pnpm instalar`, serviço `com.decidas.worker`). O app do Mac leva um worker próprio. **Nunca dois lendo ao mesmo tempo:** leituras duplicadas repetem Pendências e podem mandar a mesma resposta duas vezes.

## O que o app faz hoje (0.1)

- **Só detecta.** A cada 30 s, e quando o menu abre, roda `launchctl print gui/<uid>/com.decidas.worker`, que só lê. Se o serviço estiver carregado, o menu mostra **Worker antigo encontrado** e o app não sobe o worker dele.
- **Não desliga nada.** Não roda `unload`, `bootout`, nem mexe no `.plist`.
- **Trava de arquivo.** Todo worker, o do app e o do launchd (depois que ele reiniciar com este código), pega `~/Library/Application Support/Decidas/worker.pid` ao subir. Se a trava estiver com um processo vivo, o segundo sai com o código 75 e o app espera.

## Passo a passo

1. **Instalar o app.** Abra o `.dmg` e arraste o Decidas pra Aplicativos ([INSTALAR-MAC.md](INSTALAR-MAC.md)).
2. **O app acha o worker antigo.** O menu mostra "Worker antigo encontrado" e o botão **Ver como migrar**.
3. **Desligar o worker do launchd.** Hoje é à mão, na pasta do repositório:

   ```bash
   sh apps/worker/launchd/instalar.sh --remover
   ```

   Esse comando roda `launchctl bootout gui/<uid>/com.decidas.worker`, espera o serviço sair e apaga `~/Library/LaunchAgents/com.decidas.worker.plist`. A Central local (`com.decidas.central`) continua como está. (`launchctl unload <plist>` é o jeito antigo do mesmo comando; o script usa `bootout`.)

4. **O app assume.** Em até 30 s o app percebe que o serviço saiu e sobe o worker dele. Ele lê do ponto em que o antigo parou: `lidoAte` só avança na mesma transação que grava as mensagens, então nada se perde na troca.

### Próxima versão: o app desliga, com confirmação

O botão vai perguntar **"Worker antigo encontrado; vou desligá-lo."**, e só depois do **Desligar** da pessoa:

1. roda `launchctl bootout gui/<uid>/com.decidas.worker` e espera o `print` falhar (até 10 s);
2. confere que o pid antigo morreu e que a trava está livre;
3. só então sobe o worker do app.

Se algum passo falhar, o app não sobe nada e mostra o motivo. Isso fica pra depois porque mexe no launchd do usuário e precisa de aprovação explícita pra ser implementado e testado.

## Voltar atrás

Pra voltar ao worker do launchd (por exemplo, ao desinstalar o app):

1. No menu, toque **Sair do Decidas**. O app encerra o worker com calma (SIGTERM, espera o ciclo terminar) e solta a trava.
2. Apague o app da pasta Aplicativos. Se quiser, desligue **Abrir junto com o Mac** antes.
3. Na pasta do repositório, reinstale o serviço:

   ```bash
   sh apps/worker/launchd/instalar.sh
   ```

O worker do launchd retoma de onde o app parou, pelo mesmo `lidoAte`.

## Garantias

- **Nunca dois workers:** o app não sobe o seu com o serviço carregado, e a trava barra qualquer segundo worker.
- **Na dúvida, não reenviar:** a troca não muda o envio. Resposta em dúvida volta pra Central (ADR 0006).
- **Recuperar o que chegou:** quem assume lê desde o último `lidoAte`, como na volta do sono.
