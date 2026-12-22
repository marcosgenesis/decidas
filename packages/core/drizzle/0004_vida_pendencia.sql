ALTER TYPE "public"."status_acao" ADD VALUE 'enviando' BEFORE 'executada';--> statement-breakpoint
ALTER TYPE "public"."status_acao" ADD VALUE 'incerta' BEFORE 'desfeita';--> statement-breakpoint
ALTER TABLE "acao" ADD COLUMN "adiada_ate_anterior" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "acao" ADD COLUMN "versao" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "acao" ADD COLUMN "primeira_tentativa_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pendencia" ADD COLUMN "versao" integer DEFAULT 0 NOT NULL;