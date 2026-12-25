# Supabase (Postgres na nuvem) como banco, mesmo com o app rodando local

Apesar do app rodar no Mac (ADR 0001), os dados ficam no Supabase hospedado, não num SQLite local, para que o histórico de Pendências sobreviva a perda ou troca do Mac e para abrir caminho a acesso fora do Mac no futuro. Consequência: Pendências e trechos das mensagens saem da máquina e ficam num serviço de terceiro.

> Para vários usuários, qualificado pelo ADR 0010 e pelo [PLANO-BACKEND](../PLANO-BACKEND.md).
