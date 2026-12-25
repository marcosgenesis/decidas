# A IA roda no `claude` de cada pessoa, com a assinatura dela

Estado: **decidido na entrevista de 25/12/2026**, com uma pendência: confirmação por escrito da Anthropic.

O ADR 0004 passa a valer para cada usuário, no Mac dele: o Quite chama o `claude` **sem modificação**, logado pela própria pessoa. O Quite nunca coleta, guarda nem repassa login, token ou sessão do Claude, e não roteia pedidos por plano nenhum.

O que a página de conformidade da Anthropic diz (lida em 25/12/2026, sem data de atualização): terceiros devem usar API key; não podem oferecer login claude.ai nem rotear pedidos por planos Free/Pro/Max em nome dos usuários; a exceção é o usuário final logar no binário Claude Code não modificado com a própria assinatura. Um produto de terceiros que chama `claude -p` no Mac do usuário **não é descrito** na página. Não afirmamos que está liberado.

Decisão:

1. Beta fechado com `claude -p` na assinatura da pessoa, como no ADR 0004.
2. Antes de abrir além de amigos, perguntar à Anthropic por escrito e guardar a resposta.
3. Saída se for "não": **API key da própria pessoa** (cada um paga o que usa). Descartada: API paga por nós, que cria custo variável sem cobrança.

Consequência: o limite da assinatura é da pessoa; a fila espera o reset, como hoje.
