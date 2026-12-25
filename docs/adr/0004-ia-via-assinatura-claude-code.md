# IA via Claude Code (`claude -p`) com a assinatura do usuário, não via API paga

A triagem de mensagens e os rascunhos de Ações Sugeridas são feitos chamando o Claude Code em modo não interativo (`claude -p` com `--output-format json` e `--json-schema`), autenticado com a assinatura claude.ai do usuário, em vez da Claude API cobrada por token. Escolhido para não ter custo variável. Consequências: o uso consome os mesmos limites da assinatura que o usuário usa no dia a dia, então a triagem é feita em lotes e com pré-filtro; ao bater o limite, a fila espera o reset. Isso só vale porque o Decidas é single-user e roda na máquina do próprio usuário: a Anthropic não permite que produtos de terceiros ofereçam login claude.ai, então virar produto exigiria trocar para API key. Não usar `--bare`, que ignora o login da assinatura.

> Para vários usuários, qualificado pelo ADR 0013 e pelo [PLANO-BACKEND](../PLANO-BACKEND.md).
