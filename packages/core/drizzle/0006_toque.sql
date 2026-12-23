CREATE TABLE "toque" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tipo" text NOT NULL,
	"pendencia_id" uuid,
	"acao_id" uuid,
	"fonte" "fonte",
	"nome" text,
	"texto" text,
	"origem" text NOT NULL,
	"dispositivo" text,
	"versao_tela" text,
	"versao_servidor" text,
	"tela" jsonb,
	"banco" jsonb,
	"resultado" text NOT NULL,
	"erro" jsonb,
	"resposta_perdida" boolean DEFAULT false NOT NULL,
	"tocado_em" timestamp with time zone NOT NULL,
	"recebido_em" timestamp with time zone,
	"terminado_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "toque" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "toque" ADD CONSTRAINT "toque_pendencia_id_pendencia_id_fk" FOREIGN KEY ("pendencia_id") REFERENCES "public"."pendencia"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "toque" ADD CONSTRAINT "toque_acao_id_acao_id_fk" FOREIGN KEY ("acao_id") REFERENCES "public"."acao"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "toque_tocado_em_idx" ON "toque" USING btree ("tocado_em");--> statement-breakpoint
CREATE INDEX "toque_acao_idx" ON "toque" USING btree ("acao_id");