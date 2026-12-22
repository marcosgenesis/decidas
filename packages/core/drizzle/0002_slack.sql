ALTER TYPE "public"."fonte" ADD VALUE 'slack';--> statement-breakpoint
CREATE TABLE "fio_participado" (
	"fonte" "fonte" NOT NULL,
	"conversa_id" text NOT NULL,
	"fio" text NOT NULL,
	"ultima_em" timestamp with time zone NOT NULL,
	CONSTRAINT "fio_participado_fonte_conversa_id_fio_pk" PRIMARY KEY("fonte","conversa_id","fio")
);
--> statement-breakpoint
ALTER TABLE "fio_participado" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pendencia" ADD COLUMN "link" text;