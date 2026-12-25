# Contrato entre o app do Mac e a API: dispositivo assinado, lote atômico, versão, polling

Estado: **decidido na entrevista de 25/12/2026**; ainda não implementado.

- **Dispositivo:** no pareamento (com um Convite), o Mac gera um par de chaves e a API guarda só a chave pública. Cada requisição vai assinada. Revogar é apagar a chave pública na Central. No máximo 3 dispositivos ativos por usuário. O navegador usa a sessão do Supabase. Descartados: token longo no Keychain (vazado vale até revogar) e login Google no Mac.
- **Gravação:** `POST /sincronizar` recebe o lote lido **e** o novo `lidoAte`, tudo ou nada, na mesma transação. Isso preserva `concluirLeitura` (`lidoAte` só avança junto com as mensagens). Cada lote leva um `idLote` gerado pelo Mac; o mesmo `idLote` de novo devolve o resultado anterior sem regravar. Nunca "grava mensagens" e "avança cursor" em chamadas separadas.
- **Envio:** o estado `enviando` é gravado antes de falar com a Fonte, e `incerta` nunca é reenviada sozinha (ADR 0006). A API não reenvia nada.
- **Versões:** o app manda `X-Versao-Api`. A API aceita a atual e a anterior; mais velha responde **426**. O Mac então **só lê**, não grava, e avisa no Bot e na Central: "atualize". Nunca grava em formato que o servidor não entende.
- **Atualização:** polling de 30 s no Mac e ao focar a aba na Central, com ETag. Tempo real (Durable Object) só se a latência atrapalhar de verdade.
- **Limites:** ~60 requisições/min por dispositivo e por usuário, blob de até 64 KB, 20 mil registros por usuário. Valores em configuração, não fixos no código.
