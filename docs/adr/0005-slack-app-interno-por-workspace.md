# Slack via um app interno por workspace, em Socket Mode, agindo como o usuário

A Fonte Slack usa um app criado pelo próprio usuário em cada workspace (a partir do mesmo manifest), instalado só ali. App interno fica fora do limite que o Slack impôs em 2025 a apps distribuídos fora do Marketplace (conversations.history/replies a 1 req/min e 15 itens). O app roda em Socket Mode, então o worker local recebe as mensagens em tempo real por WebSocket sem URL pública (ADR 0001). Lê e responde com o token de usuário (xoxp), não com um bot: um bot só vê canais em que foi adicionado e não enxerga DMs. Os dois tokens de cada workspace (xapp do Socket Mode e xoxp) ficam no Keychain. A Central (que roda no mesmo Mac) recebe os tokens no painel "Adicionar workspace", confere no Slack e grava direto no Keychain; o worker relê a lista a cada ciclo, então conectar, trocar tokens ou remover não pede reinício.

Considerado e descartado: um app distribuído com OAuth (precisaria de redirect HTTPS e cairia no limite de 1 req/min) e polling puro (atraso e custo de chamadas com vários workspaces).

Consequência: em workspace que exige aprovação de apps, a instalação depende de um admin.

O tempo real não é garantia de entrega: com o Mac dormindo ou a rede fora, o Slack desiste depois de poucas tentativas, e a conexão pode parecer de pé sem estar. Por isso o worker relê DMs, menções e threads a partir do último ponto gravado a cada reconexão, ao acordar e a cada 30 minutos. O Socket Mode serve para a mensagem chegar logo; quem garante que ela chegou é a leitura.
