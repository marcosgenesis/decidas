CREATE TYPE "public"."fonte" AS ENUM('telegram', 'gmail');--> statement-breakpoint
CREATE TYPE "public"."status_acao" AS ENUM('pendente', 'executada', 'falhou', 'desfeita');--> statement-breakpoint
CREATE TYPE "public"."status_pendencia" AS ENUM('aberta', 'adiada', 'suspeita', 'feita', 'descartada');--> statement-breakpoint
CREATE TYPE "public"."tipo_acao" AS ENUM('responder', 'adiar', 'feito', 'descartar', 'confirmar_resolucao', 'reabrir');--> statement-breakpoint
CREATE TYPE "public"."tipo_pendencia" AS ENUM('pedido', 'decisao', 'promessa');--> statement-breakpoint
CREATE TABLE "acao" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pendencia_id" uuid NOT NULL,
	"tipo" "tipo_acao" NOT NULL,
	"status" "status_acao" DEFAULT 'pendente' NOT NULL,
	"texto" text,
	"adiar_ate" timestamp with time zone,
	"status_anterior" "status_pendencia" NOT NULL,
	"executar_apos" timestamp with time zone DEFAULT now() NOT NULL,
	"erro" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"executada_em" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "acao" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "conector" (
	"fonte" "fonte" PRIMARY KEY NOT NULL,
	"conta" text NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"cursor" text,
	"varredura_inicial_em" timestamp with time zone,
	"ultima_sincronizacao" timestamp with time zone,
	"ultimo_erro" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "conector" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "conversa_ignorada" (
	"fonte" "fonte" NOT NULL,
	"conversa_id" text NOT NULL,
	"nome" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversa_ignorada_fonte_conversa_id_pk" PRIMARY KEY("fonte","conversa_id")
);
--> statement-breakpoint
ALTER TABLE "conversa_ignorada" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "evento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pendencia_id" uuid,
	"tipo" text NOT NULL,
	"dados" jsonb,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "evento" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "fila_triagem" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fonte" "fonte" NOT NULL,
	"mensagem_id" text NOT NULL,
	"mensagem" jsonb NOT NULL,
	"prioritaria" boolean DEFAULT false NOT NULL,
	"tentativas" integer DEFAULT 0 NOT NULL,
	"aguardando_ate" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "fila_triagem" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mensagem_vista" (
	"fonte" "fonte" NOT NULL,
	"mensagem_id" text NOT NULL,
	"conversa_id" text NOT NULL,
	"hash" text NOT NULL,
	"vista_em" timestamp with time zone DEFAULT now() NOT NULL,
	"descartada_por" text,
	CONSTRAINT "mensagem_vista_fonte_mensagem_id_pk" PRIMARY KEY("fonte","mensagem_id")
);
--> statement-breakpoint
ALTER TABLE "mensagem_vista" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pendencia" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tipo" "tipo_pendencia" NOT NULL,
	"status" "status_pendencia" DEFAULT 'aberta' NOT NULL,
	"titulo" text NOT NULL,
	"trecho" text NOT NULL,
	"fonte" "fonte" NOT NULL,
	"conversa_id" text NOT NULL,
	"mensagem_id" text NOT NULL,
	"remetente" text,
	"canal" text,
	"pessoa_id" uuid,
	"prazo" timestamp with time zone,
	"adiada_ate" timestamp with time zone,
	"cobrancas" integer DEFAULT 0 NOT NULL,
	"rascunhos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"resposta_suspeita" text,
	"criada_em" timestamp with time zone NOT NULL,
	"resolvida_em" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "pendencia" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pessoa" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nome" text NOT NULL,
	"vip" boolean DEFAULT false NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pessoa" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pessoa_contato" (
	"pessoa_id" uuid NOT NULL,
	"fonte" "fonte" NOT NULL,
	"identificador" text NOT NULL,
	CONSTRAINT "pessoa_contato_fonte_identificador_pk" PRIMARY KEY("fonte","identificador")
);
--> statement-breakpoint
ALTER TABLE "pessoa_contato" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "resumo_envio" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"previsto_para" timestamp with time zone NOT NULL,
	"enviado_em" timestamp with time zone,
	"pendencias" jsonb,
	CONSTRAINT "resumo_envio_previsto_para_unique" UNIQUE("previsto_para")
);
--> statement-breakpoint
ALTER TABLE "resumo_envio" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "acao" ADD CONSTRAINT "acao_pendencia_id_pendencia_id_fk" FOREIGN KEY ("pendencia_id") REFERENCES "public"."pendencia"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evento" ADD CONSTRAINT "evento_pendencia_id_pendencia_id_fk" FOREIGN KEY ("pendencia_id") REFERENCES "public"."pendencia"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pendencia" ADD CONSTRAINT "pendencia_pessoa_id_pessoa_id_fk" FOREIGN KEY ("pessoa_id") REFERENCES "public"."pessoa"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pessoa_contato" ADD CONSTRAINT "pessoa_contato_pessoa_id_pessoa_id_fk" FOREIGN KEY ("pessoa_id") REFERENCES "public"."pessoa"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "acao_status_idx" ON "acao" USING btree ("status");--> statement-breakpoint
CREATE INDEX "evento_pendencia_idx" ON "evento" USING btree ("pendencia_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fila_mensagem_uq" ON "fila_triagem" USING btree ("fonte","mensagem_id");--> statement-breakpoint
CREATE INDEX "pendencia_status_idx" ON "pendencia" USING btree ("status");--> statement-breakpoint
CREATE INDEX "pendencia_conversa_idx" ON "pendencia" USING btree ("fonte","conversa_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pendencia_origem_uq" ON "pendencia" USING btree ("fonte","mensagem_id","titulo");