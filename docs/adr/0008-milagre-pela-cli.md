# Linear e Chats pelo Milagre, usando a CLI que vem no app

Com "Usar o Milagre" ligado em Conectores (desligado por padrão), o worker lê as issues do Linear pelo [Milagre](https://milagre.dev), que já tem o login, e abre Chats nele a partir das Pendências. O Decidas não guarda token do Linear e não escreve nele. A CLI usada é a que vem dentro do Milagre.app: não pede instalação e está sempre na versão do app aberto. `MILAGRE_CLI` e `MILAGRE_DATA_DIR` trocam o programa e o perfil.

Só o worker fala com o Milagre. A Central, no Mac ou na Cloudflare, grava o pedido no banco e mostra o que ele respondeu (ADR 0007).

Descartados: chave de API do Linear (mais um segredo pra guardar, e o login já existe no Milagre) e o Slack pelo Milagre (devolve texto pronto e só por leitura periódica; o app interno do ADR 0005 é em tempo real).

Como uma issue vira Pendência:

- Só a que é sua e ninguém começou (`unstarted`). Em andamento, em revisão ou aguardando deploy não espera nada de você, e seriam dezenas. Não passa pela triagem: já é um pedido.
- Quando sai de "a fazer", a Pendência fecha sozinha. É diferente da Resolução Suspeita porque aqui a Fonte afirma, ninguém está interpretando uma resposta. Se voltar pra "a fazer", é uma Pendência nova.
- "Já fiz" no Decidas não muda o Linear, e a issue parada lá não volta pra fila.
- O Milagre devolve até 50 issues por workspace. Com a lista cheia, a que sumiu continua valendo, porque pode só não ter cabido.

Como um Chat abre:

- O texto da Pendência foi escrito por outra pessoa e pode tentar dar ordens ao agente. Ele vai marcado como dado, e o Chat começa no modo que pede licença ("ask").
- Pedido com mais de 10 minutos não abre mais. Se não dá pra saber se abriu, não tenta de novo (como no ADR 0006): cada Chat gasta a assinatura.
- O Chat abre sem Project, na pasta de Chats avulsos do Milagre.

Consequência: depende do Mac ligado com o Milagre aberto, e de um formato que o Milagre pode mudar. Quando isso acontece, a leitura para com o motivo na tela e nenhuma Pendência é fechada por engano.
