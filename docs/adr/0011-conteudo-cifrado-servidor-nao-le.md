# O conteúdo é cifrado no Mac; os servidores do Quite não leem

Estado: **decidido na entrevista de 25/12/2026**; ainda não implementado.

Título, trecho, remetente, prazo, rascunhos, conversa e Pessoa VIP são cifrados **no Mac** com uma chave que só a pessoa tem. A Central no navegador decifra localmente. Isso substitui, para o produto com vários usuários, a premissa de que o servidor lê tudo (plano da Frente 1) e torna a Central montada no servidor (ADR 0007) uma Central montada no navegador.

**Em claro no servidor, só:** `usuario_id`, `fonte`, `status`, `versao`, timestamps e tamanho do blob. Ordenar, filtrar e agrupar acontecem no navegador. Resumos e Alertas saem do Mac, então o servidor não precisa de `prazo`. Adicionar um campo em claro depois é possível; tirar não é.

**Chave:** gerada no primeiro pareamento, guardada no Keychain do Mac, e recuperável por uma **frase de 12 palavras** mostrada uma vez. No celular a pessoa digita a frase ou lê um QR do Mac. Sem a frase, perder o Mac é perder o histórico; as Fontes são reconectadas e recomeça-se. Descartada: cópia da chave cifrada por senha no servidor (a promessa deixa de ser "só você tem a chave").

**O que a promessa diz:** "os servidores do Quite não leem seu conteúdo". Ela não diz que ninguém lê: o Claude da própria pessoa lê o que passa no pré-filtro (ADR 0013) e as Fontes continuam sendo as Fontes. O onboarding diz isso com essas palavras.

O servidor não consegue, sem a chave: buscar texto, exportar em claro, resumir, avisar prazo ou ajudar a "recuperar" uma Pendência. Suporte e exportação passam pelo Mac (ADR 0016).

Consequências: reescrever a Central para decifrar no cliente; o legado precisa ser cifrado na migração, no Mac, com a chave do dono; cifra e frase de recuperação viram o item de maior risco técnico e pedem revisão de alguém de segurança antes de abrir além dos amigos.
