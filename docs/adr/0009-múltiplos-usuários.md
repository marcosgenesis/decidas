# Múltiplos usuários com dados separados por dono

Data: 24/12/2026. Estado: **proposta para implementação**. Este ADR registra a mudança pretendida; o código atual ainda é single-user. Plano de execução: [Frente 1](../PLANO-FRENTE-1.md).

## Contexto

O Quite (novo nome do Decidas, `tudoquite`) foi construído para uma pessoa nas próprias contas. README e CONTEXT expressam esse limite. O banco Supabase do [ADR 0003](0003-supabase-como-banco.md) não tem dono nas tabelas: deduplicação, VIPs, silêncios, filas, Histórico e Resumos são globais. O login permite e-mails da allowlist, mas a identidade não chega ao repositório. Adicionar um segundo e-mail hoje daria acesso aos mesmos dados.

A Central pode rodar no Mac ou na Cloudflare, enquanto leitura/envio continuam no Mac ([ADR 0007](0007-central-na-cloudflare.md)). Ambas usam conexão Postgres privilegiada, que ignora RLS; habilitar RLS sem políticas bloqueia clientes diretos, mas não separa as consultas do servidor.

O [ADR 0004](0004-ia-via-assinatura-claude-code.md) depende expressamente do uso pessoal de `claude -p` com a assinatura do dono. Preparar dados para múltiplos usuários não elimina essa restrição nem permite processar mensagens de terceiros com a assinatura, Keychain ou Milagre do dono atual.

## Decisão

Substituir a premissa de uma única pessoa por **um espaço de dados independente para cada usuário do Supabase Auth**, sem compartilhamento de Pendências entre usuários.

1. As 14 tabelas atuais recebem `usuario_id uuid NOT NULL`, sem default, referenciando `auth.users.id` com exclusão restrita. O dono vem de `claims.sub` validado no servidor. E-mail e identidade das Fontes não identificam o espaço de dados.
2. Chaves naturais e unicidades de deduplicação/reserva incluem o dono: Conectores, Contatos, conversas ignoradas, mensagens vistas, origem de Pendências, fila, threads e horário de Resumo. `milagre` passa de singleton `'unico'` a uma linha por dono. Toque e Chat, cujos IDs vêm do cliente, usam PK `(usuario_id,id)`. Outros IDs UUID permanecem estáveis.
3. FKs entre entidades usam `(usuario_id,id)` para impedir referências cruzadas, mesmo se uma escrita contiver IDs válidos de outro usuário. Relações opcionais mantêm dono obrigatório. Na relação Pendência–Pessoa, a exclusão passa a ser restrita; desvincular Pendências antes de excluir Pessoa exige transação explícita.
4. `RepoDrizzle` e funções de persistência exigem dono. Leituras, joins, agregados, locks, atualizações, exclusões, conflitos e recuperação de filas são filtrados no banco. IDs recebidos do navegador ou da IA não autorizam acesso. Ausência de identidade recusa a operação; não existe dono padrão.
5. Cada requisição web cria repositório com `context.usuario.id`; não há repo autenticado global. Worker/CLI atuais são processos confiáveis de um dono explícito, inicialmente configurado por `DECIDAS_USUARIO_ID`. O processo não infere dono de contas conectadas nem percorre todos os usuários usando credenciais locais. Keychain só é acessível quando a sessão corresponde ao dono daquele Mac. Estado em memória e filas do navegador também respeitam a identidade.
6. Manter Supabase/Postgres e a separação Central–worker do ADR 0007. Acesso direto às tabelas por `anon`/`authenticated` continua negado. Esta frente usa filtros explícitos no servidor e FKs compostas; não apresenta o RLS atual como barreira entre usuários da conexão privilegiada. Não distribuir essa conexão a instalações não confiáveis.
7. Atribuir todos os dados legados ao UUID **explicitamente confirmado** do usuário atual, em migration transacional e com manutenção coordenada. Não escolher o primeiro usuário/e-mail e não deixar default permanente. Preservar conteúdo, IDs, cursores e estados de envio. Descrever expansão compatível, backfill, contrato e rollback no plano antes de executar.

Esta decisão amplia o modelo do ADR 0003 e qualifica a publicação descrita no ADR 0007: múltiplas sessões só podem ser liberadas depois de identidade, isolamento e migração completos. Não substitui o ADR 0004 por uma licença implícita de atender terceiros. Os ADRs 0006 e 0008 mantêm a regra de não repetir envios/aberturas de Chat incertos, agora por dono.

## Dependência da Frente 2 e fora do escopo

A definição da Frente 2 não está nos documentos atuais. O contrato exigido por esta decisão é fornecer execução e credenciais corretamente vinculadas ao usuário e resolver a substituição do uso pessoal de Claude Code para uso como produto. Implementação de infraestrutura, autenticação do worker para terceiros, armazenamento/distribuição de segredos, provedor de IA, onboarding público e cobrança ficam fora da Frente 1. O plano não escolhe nem implementa essas soluções.

Os PRs de isolamento podem avançar com usuários sintéticos e doubles dos serviços externos. Atender outra pessoa com processamento real depende da Frente 2 e da reconciliação explícita com o ADR 0004. A allowlist não será ampliada como atalho antes disso.

## Alternativas consideradas

- **Só ampliar a allowlist:** rejeitada; autentica mais pessoas sem separar seus dados.
- **Filtrar apenas Pendências ou apenas na UI:** rejeitada; deixa Contatos, Histórico, deduplicação, prompts, ações em segundo plano e credenciais compartilhados.
- **Somente `usuario_id` sem novas chaves/FKs:** rejeitada; chaves globais causariam colisões e relações válidas poderiam apontar para dados de outro dono.
- **Banco/projeto Supabase separado por usuário:** não adotado nesta frente; exigiria provisionamento e operação independentes. Escolhemos schema compartilhado com limites explícitos por usuário.
- **Confiar somente em RLS/`auth.uid()` com a conexão atual:** rejeitada; essa conexão ignora RLS e não recebe a sessão do navegador. Trocar papéis e acesso ao banco seria outra decisão, especialmente se a Frente 2 mudar quem pode executar SQL.

## Consequências

- Um mesmo contato, workspace, mensagem ou horário pode existir para A e B com estado independente. Nenhuma contagem, prompt, notificação ou comando usa dados de outro dono.
- Aumentam os parâmetros obrigatórios, índices e constraints. Funções puras continuam puras; o escopo é aplicado antes de montar suas entradas.
- O deploy passa a exigir coordenação entre schema, Central local/nuvem e worker. O pipeline atual publica `main` automaticamente e não migra o banco; versões intermediárias não podem ser liberadas isoladamente.
- Backfill errado pode expor todo o legado. UUID confirmado, backup, ensaio em staging e validação das 14 tabelas são condições de corte. Depois de admitir outro usuário, rollback para binários globais é proibido.
- Os filtros protegem os caminhos da aplicação, mas não contêm alguém com a senha privilegiada do Postgres. A Frente 2 precisa respeitar essa fronteira ou substituí-la por uma arquitetura de acesso restrito.
- Exclusão de usuário/Pessoa passa a exigir fluxo explícito, em vez de cascata silenciosa do Auth. Histórico de conta removida continua preservado.
- A aceitação requer testes A/B no mesmo banco, FKs cruzadas rejeitadas, migration do legado, sessões concorrentes, prompts/filas/envios isolados e proteção do Keychain. A suíte atual verde, sozinha, não prova isolamento.
- Nenhuma mudança de código, SQL executável, credencial ou infraestrutura acompanha este ADR. Implementação ocorrerá na ordem de PRs e com os critérios definidos no plano.
