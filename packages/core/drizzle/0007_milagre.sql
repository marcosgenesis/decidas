ALTER TYPE "public"."fonte" ADD VALUE 'linear';--> statement-breakpoint
CREATE TABLE "chat_milagre" (
	"id" uuid PRIMARY KEY NOT NULL,
	"pendencia_id" uuid NOT NULL,
	"status" text DEFAULT 'pedido' NOT NULL,
	"link" text,
	"erro" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chat_milagre" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "milagre" (
	"id" text PRIMARY KEY DEFAULT 'unico' NOT NULL,
	"ligado" boolean DEFAULT false NOT NULL,
	"workspaces" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"erro" text,
	"conferido_em" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "milagre" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_milagre" ADD CONSTRAINT "chat_milagre_pendencia_id_pendencia_id_fk" FOREIGN KEY ("pendencia_id") REFERENCES "public"."pendencia"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_milagre_pendencia_idx" ON "chat_milagre" USING btree ("pendencia_id");--> statement-breakpoint
CREATE INDEX "chat_milagre_status_idx" ON "chat_milagre" USING btree ("status");