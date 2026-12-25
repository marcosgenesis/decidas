# Fontes no beta fechado: Telegram, Slack e Linear; Gmail só em modo Teste

Estado: **decidido na entrevista de 25/12/2026**.

- **Telegram:** conta pessoal (MTProto), sessão só no Keychain do Mac, com um `api_id` **nosso** no beta (ADR 0002). Bot oficial não lê DMs; o bot atual segue só para Resumos. A página de licenciamento de conteúdo do Telegram proíbe usar dados para treinar ou desenvolver IA sem consentimento explícito e contínuo de todos os usuários envolvidos, com exceção para dados "estritamente necessários" para operar um cliente. Nada vai para nosso servidor em claro e nada treina modelo; o risco restante é o `api_id` compartilhado. **Não confirmado:** o limite de 24h de bots conectados à conta; confirmar antes de descartar essa opção de vez.
- **Slack:** app interno por workspace, como no ADR 0005, instalado por cada pessoa. Mantém o limite do ADR 0005 e a dependência de admin.
- **Linear:** pelo Milagre, só no Mac (ADR 0008).
- **Gmail:** `gmail.readonly` é escopo restrito. No beta fica em modo Teste (até 100 usuários de teste, acesso derrubado a cada 7 dias, aviso claro para reconectar). Sair do modo Teste exige verificação (semanas) e, se os dados passam por servidor, avaliação de segurança anual por avaliador do Google. **Em aberto:** se blobs cifrados que só guardamos contam como "armazenar". Quem responde é o avaliador. A verificação fica para depois do beta.
