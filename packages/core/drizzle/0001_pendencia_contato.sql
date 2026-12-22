ALTER TABLE "pendencia" ADD COLUMN "contato_id" text;--> statement-breakpoint
ALTER TABLE "pendencia" ADD COLUMN "em_grupo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Telegram: em conversa privada o id do chat é o da outra pessoa; grupos têm id negativo.
UPDATE "pendencia" SET "em_grupo" = ("conversa_id" LIKE '-%'), "contato_id" = CASE WHEN "conversa_id" LIKE '-%' THEN NULL ELSE "conversa_id" END WHERE "fonte" = 'telegram';
