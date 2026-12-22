import { sql } from "drizzle-orm";
import {
	boolean,
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	primaryKey,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";

/*
 * Banco do Decidas (Supabase/Postgres). Guarda Pendências e o mínimo para
 * deduplicar e retomar leituras — nunca o corpo completo das mensagens (ADR 0003).
 * RLS ligado em todas as tabelas, sem políticas: só o servidor (conexão direta)
 * lê e escreve; a chave anônima não acessa nada.
 */

export const fonteEnum = pgEnum("fonte", ["telegram", "gmail", "slack"]);
export const tipoPendenciaEnum = pgEnum("tipo_pendencia", [
	"pedido",
	"decisao",
	"promessa",
]);
export const statusPendenciaEnum = pgEnum("status_pendencia", [
	"aberta",
	"adiada",
	"suspeita",
	"feita",
	"descartada",
]);
export const tipoAcaoEnum = pgEnum("tipo_acao", [
	"responder",
	"adiar",
	"feito",
	"descartar",
	"confirmar_resolucao",
	"reabrir",
]);
export const statusAcaoEnum = pgEnum("status_acao", [
	"pendente",
	/** Saindo agora. Se o worker cair aqui, não dá pra saber se saiu. */
	"enviando",
	"executada",
	/** Certo que não saiu. */
	"falhou",
	/** Não dá pra saber se saiu; nunca é reenviada sozinha. */
	"incerta",
	"desfeita",
]);

const criadoEm = () =>
	timestamp("criado_em", { withTimezone: true }).notNull().defaultNow();

/** Conector autenticado de uma Fonte e o cursor de leitura. Segredos ficam no Keychain. */
export const conector = pgTable("conector", {
	fonte: fonteEnum("fonte").primaryKey(),
	conta: text("conta").notNull(),
	ativo: boolean("ativo").notNull().default(true),
	/** Último update do Telegram / historyId do Gmail processado. */
	cursor: text("cursor"),
	varreduraInicialEm: timestamp("varredura_inicial_em", { withTimezone: true }),
	ultimaSincronizacao: timestamp("ultima_sincronizacao", {
		withTimezone: true,
	}),
	ultimoErro: text("ultimo_erro"),
	/** Pausado pela Central: o worker não lê até retomar. */
	pausado: boolean("pausado").notNull().default(false),
	/** A Central pediu "Sincronizar agora"; o worker limpa depois de ler. */
	sincronizarPedidoEm: timestamp("sincronizar_pedido_em", {
		withTimezone: true,
	}),
	criadoEm: criadoEm(),
}).enableRLS();

/**
 * Contas dentro de um Conector que tem várias (os workspaces do Slack).
 * O worker escreve o estado; a Central escreve `pausada` e o pedido.
 */
export const contaConector = pgTable(
	"conta_conector",
	{
		fonte: fonteEnum("fonte").notNull(),
		contaId: text("conta_id").notNull(),
		nome: text("nome").notNull(),
		/** Ex.: domínio do workspace. */
		detalhe: text("detalhe"),
		conectada: boolean("conectada").notNull().default(false),
		erro: text("erro"),
		sincronizadaEm: timestamp("sincronizada_em", { withTimezone: true }),
		pausada: boolean("pausada").notNull().default(false),
		sincronizarPedidoEm: timestamp("sincronizar_pedido_em", {
			withTimezone: true,
		}),
		criadoEm: criadoEm(),
	},
	(t) => [primaryKey({ columns: [t.fonte, t.contaId] })],
).enableRLS();

export const pessoa = pgTable("pessoa", {
	id: uuid("id").primaryKey().defaultRandom(),
	nome: text("nome").notNull(),
	vip: boolean("vip").notNull().default(false),
	criadoEm: criadoEm(),
}).enableRLS();

/** Como achar a Pessoa em cada Fonte (e-mail, id/@ do Telegram). */
export const pessoaContato = pgTable(
	"pessoa_contato",
	{
		pessoaId: uuid("pessoa_id")
			.notNull()
			.references(() => pessoa.id, { onDelete: "cascade" }),
		fonte: fonteEnum("fonte").notNull(),
		identificador: text("identificador").notNull(),
	},
	(t) => [primaryKey({ columns: [t.fonte, t.identificador] })],
).enableRLS();

/** Conversas que o usuário pediu pra ignorar (grupos barulhentos etc.). */
export const conversaIgnorada = pgTable(
	"conversa_ignorada",
	{
		fonte: fonteEnum("fonte").notNull(),
		conversaId: text("conversa_id").notNull(),
		nome: text("nome"),
		criadoEm: criadoEm(),
	},
	(t) => [primaryKey({ columns: [t.fonte, t.conversaId] })],
).enableRLS();

/** Só para deduplicar: id externo + hash, sem corpo. */
export const mensagemVista = pgTable(
	"mensagem_vista",
	{
		fonte: fonteEnum("fonte").notNull(),
		mensagemId: text("mensagem_id").notNull(),
		conversaId: text("conversa_id").notNull(),
		hash: text("hash").notNull(),
		vistaEm: timestamp("vista_em", { withTimezone: true })
			.notNull()
			.defaultNow(),
		/** Motivo do pré-filtro quando não foi para a triagem. */
		descartadaPor: text("descartada_por"),
	},
	(t) => [primaryKey({ columns: [t.fonte, t.mensagemId] })],
).enableRLS();

export const pendencia = pgTable(
	"pendencia",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		tipo: tipoPendenciaEnum("tipo").notNull(),
		status: statusPendenciaEnum("status").notNull().default("aberta"),
		/** Sobe a cada mudança de status; diz se uma ação ainda é a última. */
		versao: integer("versao").notNull().default(0),
		titulo: text("titulo").notNull(),
		trecho: text("trecho").notNull(),
		fonte: fonteEnum("fonte").notNull(),
		conversaId: text("conversa_id").notNull(),
		mensagemId: text("mensagem_id").notNull(),
		/** Nome exibido na Fonte (quando não há Pessoa cadastrada). */
		remetente: text("remetente"),
		/** Id do remetente na Fonte (ou do interlocutor, nas Promessas). Para marcar VIP. */
		contatoId: text("contato_id"),
		emGrupo: boolean("em_grupo").notNull().default(false),
		/** Link direto pra mensagem (Slack); nas outras Fontes é montado pelos ids. */
		link: text("link"),
		canal: text("canal"),
		pessoaId: uuid("pessoa_id").references(() => pessoa.id, {
			onDelete: "set null",
		}),
		prazo: timestamp("prazo", { withTimezone: true }),
		adiadaAte: timestamp("adiada_ate", { withTimezone: true }),
		cobrancas: integer("cobrancas").notNull().default(0),
		rascunhos: jsonb("rascunhos")
			.$type<string[]>()
			.notNull()
			.default(sql`'[]'::jsonb`),
		/** Resposta do usuário fora do Decidas que levantou a Resolução Suspeita. */
		respostaSuspeita: text("resposta_suspeita"),
		criadaEm: timestamp("criada_em", { withTimezone: true }).notNull(),
		resolvidaEm: timestamp("resolvida_em", { withTimezone: true }),
	},
	(t) => [
		index("pendencia_status_idx").on(t.status),
		index("pendencia_conversa_idx").on(t.fonte, t.conversaId),
		uniqueIndex("pendencia_origem_uq").on(t.fonte, t.mensagemId, t.titulo),
	],
).enableRLS();

/** Ações do usuário sobre Pendências; as que falam com pessoas passam por Confirmação. */
export const acao = pgTable(
	"acao",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		pendenciaId: uuid("pendencia_id")
			.notNull()
			.references(() => pendencia.id, { onDelete: "cascade" }),
		tipo: tipoAcaoEnum("tipo").notNull(),
		status: statusAcaoEnum("status").notNull().default("pendente"),
		texto: text("texto"),
		adiarAte: timestamp("adiar_ate", { withTimezone: true }),
		/** Status da Pendência antes da ação, para o Desfazer. */
		statusAnterior: statusPendenciaEnum("status_anterior").notNull(),
		adiadaAteAnterior: timestamp("adiada_ate_anterior", { withTimezone: true }),
		/** Versão da Pendência logo depois desta ação. */
		versao: integer("versao").notNull().default(0),
		/** Primeira tentativa de envio; a janela de novas tentativas conta daqui. */
		primeiraTentativaEm: timestamp("primeira_tentativa_em", {
			withTimezone: true,
		}),
		/** Respostas esperam alguns segundos antes de sair, para dar tempo de Desfazer. */
		executarApos: timestamp("executar_apos", { withTimezone: true })
			.notNull()
			.defaultNow(),
		erro: text("erro"),
		criadoEm: criadoEm(),
		executadaEm: timestamp("executada_em", { withTimezone: true }),
	},
	(t) => [index("acao_status_idx").on(t.status)],
).enableRLS();

/** Log append-only: histórico e calibração da triagem. */
export const evento = pgTable(
	"evento",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		pendenciaId: uuid("pendencia_id").references(() => pendencia.id, {
			onDelete: "cascade",
		}),
		tipo: text("tipo").notNull(),
		dados: jsonb("dados").$type<Record<string, unknown>>(),
		criadoEm: criadoEm(),
	},
	(t) => [index("evento_pendencia_idx").on(t.pendenciaId)],
).enableRLS();

/** Mensagens que passaram no pré-filtro e esperam a triagem em lote. */
export const filaTriagem = pgTable(
	"fila_triagem",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		fonte: fonteEnum("fonte").notNull(),
		mensagemId: text("mensagem_id").notNull(),
		/** Mensagem normalizada; apagada assim que a triagem conclui. */
		mensagem: jsonb("mensagem").$type<Record<string, unknown>>().notNull(),
		prioritaria: boolean("prioritaria").notNull().default(false),
		tentativas: integer("tentativas").notNull().default(0),
		aguardandoAte: timestamp("aguardando_ate", { withTimezone: true }),
		criadoEm: criadoEm(),
	},
	(t) => [uniqueIndex("fila_mensagem_uq").on(t.fonte, t.mensagemId)],
).enableRLS();

/** Threads em que o usuário escreveu: respostas novas nelas entram na triagem (Slack). */
export const fioParticipado = pgTable(
	"fio_participado",
	{
		fonte: fonteEnum("fonte").notNull(),
		conversaId: text("conversa_id").notNull(),
		fio: text("fio").notNull(),
		ultimaEm: timestamp("ultima_em", { withTimezone: true }).notNull(),
	},
	(t) => [primaryKey({ columns: [t.fonte, t.conversaId, t.fio] })],
).enableRLS();

export const resumoEnvio = pgTable("resumo_envio", {
	id: uuid("id").primaryKey().defaultRandom(),
	previstoPara: timestamp("previsto_para", { withTimezone: true })
		.notNull()
		.unique(),
	enviadoEm: timestamp("enviado_em", { withTimezone: true }),
	pendencias: jsonb("pendencias").$type<string[]>(),
}).enableRLS();
