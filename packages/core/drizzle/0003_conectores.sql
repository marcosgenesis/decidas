CREATE TABLE "conta_conector" (
	"fonte" "fonte" NOT NULL,
	"conta_id" text NOT NULL,
	"nome" text NOT NULL,
	"detalhe" text,
	"conectada" boolean DEFAULT false NOT NULL,
	"erro" text,
	"sincronizada_em" timestamp with time zone,
	"pausada" boolean DEFAULT false NOT NULL,
	"sincronizar_pedido_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conta_conector_fonte_conta_id_pk" PRIMARY KEY("fonte","conta_id")
);
--> statement-breakpoint
ALTER TABLE "conta_conector" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "conector" ADD COLUMN "pausado" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "conector" ADD COLUMN "sincronizar_pedido_em" timestamp with time zone;