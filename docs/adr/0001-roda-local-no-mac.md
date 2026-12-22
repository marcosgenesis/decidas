# Roda localmente no Mac, não em servidor

O Decidas (app TanStack Start + worker que escuta Telegram e Gmail) roda no Mac do usuário, não numa VPS, por simplicidade e custo zero de infraestrutura. Custo aceito: com o Mac desligado ou dormindo nada é capturado em tempo real nem Resumos são enviados; o worker roda como serviço do launchd e, ao voltar, recupera o que perdeu e envia Resumos atrasados. A persistência fica fora da máquina (ver ADR 0003).
