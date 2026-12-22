# Telegram lido como cliente da conta do usuário (MTProto), não via Bot API

A Fonte Telegram conecta como um cliente da própria conta do usuário (MTProto, com api_id próprio), porque um bot só enxerga chats em que foi adicionado e não vê conversas privadas. Isso dá acesso total à conta, então a sessão é um segredo crítico e a automação evita padrões de spam pra não arriscar restrição. Um bot separado existe só pra mandar Resumos ao usuário.
