-- Escrita à mão: junta `conector` (por Fonte) e `conta_conector` (por conta)
-- numa linha por conta, levando o que já foi lido.
ALTER TABLE "conector" RENAME TO "conector_antigo";--> statement-breakpoint
CREATE TABLE "conector" (
	"fonte" "fonte" NOT NULL,
	"conta_id" text NOT NULL,
	"nome" text,
	"detalhe" text,
	"conectada" boolean DEFAULT false NOT NULL,
	"erro" text,
	"precisa_de_voce" boolean DEFAULT false NOT NULL,
	"avisado_em" timestamp with time zone,
	"cursor" text,
	"lido_ate" timestamp with time zone,
	"varredura_inicial_em" timestamp with time zone,
	"pausada" boolean DEFAULT false NOT NULL,
	"sincronizar_pedido_em" timestamp with time zone,
	"falhas" integer DEFAULT 0 NOT NULL,
	"proxima_tentativa_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conector_fonte_conta_id_pk" PRIMARY KEY("fonte","conta_id")
);
--> statement-breakpoint
ALTER TABLE "conector" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
INSERT INTO "conector" ("fonte", "conta_id", "conectada", "cursor", "lido_ate", "varredura_inicial_em", "pausada", "criado_em")
SELECT "fonte", "conta", true, "cursor", "ultima_sincronizacao", "varredura_inicial_em", "pausado", "criado_em"
FROM "conector_antigo" WHERE "fonte" <> 'slack';--> statement-breakpoint
-- No Slack a data antiga avançava sem conferir o que chegou: volta um dia e relê.
INSERT INTO "conector" ("fonte", "conta_id", "nome", "detalhe", "conectada", "lido_ate", "varredura_inicial_em", "pausada", "criado_em")
SELECT c."fonte", c."conta_id", c."nome", c."detalhe", c."conectada", c."sincronizada_em" - interval '1 day',
	(a."cursor"::jsonb -> c."conta_id" ->> 'varredura')::timestamptz, c."pausada", c."criado_em"
FROM "conta_conector" c LEFT JOIN "conector_antigo" a ON a."fonte" = c."fonte";--> statement-breakpoint
DROP TABLE "conta_conector";--> statement-breakpoint
DROP TABLE "conector_antigo";
