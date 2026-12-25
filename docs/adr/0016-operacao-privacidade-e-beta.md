# Operação, privacidade, cobrança e beta fechado

Estado: **decidido na entrevista de 25/12/2026**. Nada aqui é parecer jurídico.

- **Beta:** 5 a 10 pessoas, **só por convite** (códigos de uso único gerados pelo dono). Sem cadastro aberto.
- **Ambientes:** dois projetos Supabase, staging e produção. A migration roda por um job do CI com **aprovação manual**, antes da publicação do Worker. Ninguém mexe no banco direto. Testes seguem com PGlite.
- **Monitoramento:** logs só com `usuario_id`, rota, status, latência, versão do app e código de erro. Nunca corpo de requisição nem blob. Sem serviço de monitoramento de terceiros que receba payload.
- **Suporte:** pacote de diagnóstico gerado no Mac (Histórico de ações, sem texto de mensagem), enviado só se a pessoa quiser.
- **Backup:** o do Supabase, que só tem blobs cifrados. Sem cópia nossa.
- **Exclusão:** "Excluir minha conta" apaga tudo por `usuario_id` e revoga os dispositivos; backups expiram em até 30 dias, e isso é dito à pessoa.
- **Exportação:** feita no Mac, que decifra. O servidor não exporta em claro.
- **LGPD:** política de privacidade curta, consentimento no pareamento, contato do encarregado e lista de suboperadores (Supabase, Cloudflare, Anthropic pela assinatura da pessoa, Telegram, Slack). Um advogado revisa antes de abrir além dos amigos.
- **Custo e cobrança:** estimativa de US$ 30–60/mês para 10 pessoas (a confirmar nos preços vigentes). Beta grátis. Rever após 30 dias com o custo medido por usuário. Cobrança, impostos e nota ficam fora do beta.
