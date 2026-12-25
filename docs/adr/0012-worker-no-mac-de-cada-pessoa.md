# O worker continua no Mac de cada pessoa; a nuvem guarda e mostra

Estado: **decidido na entrevista de 25/12/2026**.

Para vários usuários, o ADR 0001 vale por pessoa: ler as Fontes, fazer a triagem, enviar Respostas e mandar Resumos e Alertas roda no **Mac de cada uma**. A nuvem guarda blobs cifrados, autentica dispositivos e serve a Central.

| Roda no Mac | Roda na nuvem | Com o Mac desligado |
|---|---|---|
| Telegram (sessão no Keychain), Slack, Gmail, Linear pelo Milagre | API, banco, Central no navegador | Dá para ver e resolver Pendências |
| Triagem com o Claude da pessoa | Convites, pareamento, limites | Nada novo chega |
| Envio de Respostas, Bot de Resumos e Alertas | | Respostas só saem quando o Mac acorda |

Escolhido em vez de um worker na nuvem porque a nuvem teria de guardar sessões do Telegram e tokens, e rodar a triagem com credenciais que a Anthropic não deixa um terceiro usar (ADR 0013). Custo aceito: sem Mac ligado, nada de tempo real, o mesmo do ADR 0001.

Os ADRs 0006 (na dúvida não reenviar) e 0008 (Milagre) continuam valendo, por pessoa. O servidor nunca fala com uma Fonte e nunca reenvia nada.
