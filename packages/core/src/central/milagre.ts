import { and, asc, desc, eq, inArray, lt } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import {
	chatMilagre,
	evento,
	milagre,
	pendencia,
	pessoa,
} from "../db/schema.ts";
import {
	conversaLinear,
	type PlanoLinear,
	trechoDaIssue,
} from "../milagre/index.ts";
import { type ContaConector, executarComando } from "./estado-conector.ts";
import {
	type ComandoMilagre,
	MILAGRE_DESLIGADO,
	MilagreRecusou,
} from "./milagre-tipos.ts";
import { type ChatVM, PendenciaNaoEncontrada } from "./tipos.ts";
import { fecharPelaFonte, type Tx } from "./vida.ts";

/*
 * O que o banco sabe do Milagre (ADR 0008): se está ligado, as issues do Linear
 * que viram Pendência e os Chats pedidos. A Central pede; o worker obedece.
 */

export type EstadoMilagre = typeof milagre.$inferSelect;

const DESLIGADO: EstadoMilagre = {
	id: "unico",
	ligado: false,
	workspaces: [],
	erro: null,
	conferidoEm: null,
};

export async function lerMilagre(db: Db | Tx): Promise<EstadoMilagre> {
	const [m] = await db.select().from(milagre);
	return m ?? DESLIGADO;
}

// --- A Central pede -----------------------------------------------------------

export async function executarMilagre(
	db: Db,
	cmd: ComandoMilagre,
	agora: Date,
	/** O id do Chat é o do toque: é assim que o Histórico liga os dois. */
	id: string,
): Promise<void> {
	if (cmd.tipo === "ligar") {
		const novo = { ligado: cmd.ligado, erro: null, conferidoEm: null };
		await db
			.insert(milagre)
			.values(novo)
			.onConflictDoUpdate({ target: milagre.id, set: novo });
		// Religar busca na hora o que mudou enquanto estava desligado.
		if (cmd.ligado)
			await executarComando(
				db,
				{ tipo: "sincronizar", fonte: "linear" },
				agora,
			);
		return;
	}
	const m = await lerMilagre(db);
	if (!m.ligado) throw new MilagreRecusou(MILAGRE_DESLIGADO);
	if (cmd.tipo === "ler_workspace") {
		const w = m.workspaces.find((x) => x.id === cmd.id);
		if (!w) throw new MilagreRecusou("Esse workspace não está no Milagre.");
		return executarComando(
			db,
			{
				tipo: "registrar_conta",
				fonte: "linear",
				contaId: w.id,
				nome: w.nome,
				detalhe: null,
			},
			agora,
		);
	}
	return db.transaction(async (tx) => {
		// A trava segura o clique duplo.
		const [p] = await tx
			.select({ id: pendencia.id })
			.from(pendencia)
			.where(eq(pendencia.id, cmd.pendenciaId))
			.for("update");
		if (!p) throw new PendenciaNaoEncontrada(cmd.pendenciaId);
		const [andando] = await tx
			.select({ id: chatMilagre.id })
			.from(chatMilagre)
			.where(
				and(
					eq(chatMilagre.pendenciaId, p.id),
					inArray(chatMilagre.status, ["pedido", "abrindo"]),
				),
			);
		if (andando) throw new MilagreRecusou("Esse Chat já está abrindo.");
		await tx
			.insert(chatMilagre)
			.values({ id, pendenciaId: p.id, criadoEm: agora });
	});
}

/** O último Chat de cada Pendência. */
export async function chatsDas(
	db: Db,
	pendencias: string[],
): Promise<Map<string, ChatVM>> {
	if (!pendencias.length) return new Map();
	const linhas = await db
		.selectDistinctOn([chatMilagre.pendenciaId])
		.from(chatMilagre)
		.where(inArray(chatMilagre.pendenciaId, pendencias))
		.orderBy(chatMilagre.pendenciaId, desc(chatMilagre.criadoEm));
	return new Map(
		linhas.map((c) => [
			c.pendenciaId,
			{
				status: c.status === "pedido" ? "abrindo" : c.status,
				link: c.link,
				erro: c.erro,
			},
		]),
	);
}

// --- O worker confere ---------------------------------------------------------

/** O que a CLI respondeu. Se desligaram no meio, não grava. */
export async function gravarConferencia(
	db: Db,
	r: { workspaces: EstadoMilagre["workspaces"] } | { erro: string },
	agora: Date,
): Promise<void> {
	await db
		.update(milagre)
		.set({
			conferidoEm: agora,
			...("erro" in r
				? { erro: r.erro.slice(0, 300) }
				: { erro: null, workspaces: r.workspaces }),
		})
		.where(eq(milagre.ligado, true));
}

const ABERTAS = ["aberta", "adiada", "suspeita"] as const;

/**
 * Issue que entrou em "a fazer" vira Pendência; a que saiu fecha a dela. Sem
 * triagem: ser sua e estar esperando já é o pedido.
 */
export async function gravarIssues(
	tx: Tx,
	conta: Pick<ContaConector, "contaId" | "nome">,
	plano: PlanoLinear,
	agora: Date,
	/** Reconectou: não recria o que você já resolveu por aqui. */
	varredura: boolean,
): Promise<{ novas: number; fechadas: number }> {
	const r = { novas: 0, fechadas: 0 };
	const conversa = (chave: string) => conversaLinear(conta.contaId, chave);
	const existentes = async (chaves: string[], soAbertas: boolean) =>
		chaves.length
			? tx
					.select({ id: pendencia.id, conversaId: pendencia.conversaId })
					.from(pendencia)
					.where(
						and(
							eq(pendencia.fonte, "linear"),
							inArray(pendencia.conversaId, chaves.map(conversa)),
							soAbertas ? inArray(pendencia.status, ABERTAS) : undefined,
						),
					)
			: [];

	for (const p of await existentes(plano.sairam, true))
		if (await fecharPelaFonte(tx, p.id, agora)) r.fechadas++;

	const ja = new Set(
		(
			await existentes(
				plano.entraram.map((i) => i.key),
				!varredura,
			)
		).map((p) => p.conversaId),
	);
	for (const i of plano.entraram) {
		const conversaId = conversa(i.key);
		if (ja.has(conversaId)) continue;
		const [p] = await tx
			.insert(pendencia)
			.values({
				tipo: "pedido",
				titulo: i.title.trim() || i.key,
				trecho: trechoDaIssue(i.description),
				fonte: "linear",
				conversaId,
				// Cada volta pra "a fazer" é um pedido novo.
				mensagemId: `${conversaId}:${agora.getTime()}`,
				remetente: conta.nome,
				canal: i.key,
				link: i.url,
				criadaEm: agora,
			})
			.onConflictDoNothing()
			.returning({ id: pendencia.id });
		if (!p) continue;
		await tx.insert(evento).values({
			pendenciaId: p.id,
			tipo: "criada",
			dados: { tipo: "pedido" },
		});
		r.novas++;
	}
	return r;
}

// --- O worker abre os Chats ---------------------------------------------------

/** Pedido mais velho que isso não abre mais: você já foi fazer outra coisa. */
export const VALIDADE_CHAT_MS = 10 * 60_000;

async function terminar(
	db: Db,
	id: string,
	fim: { status: "aberto"; link: string } | { status: "falhou"; erro: string },
): Promise<void> {
	await db.transaction(async (tx) => {
		const [c] = await tx
			.update(chatMilagre)
			.set(fim)
			.where(
				and(
					eq(chatMilagre.id, id),
					inArray(chatMilagre.status, ["pedido", "abrindo"]),
				),
			)
			.returning({ pendenciaId: chatMilagre.pendenciaId });
		if (!c) return;
		await tx.insert(evento).values({
			pendenciaId: c.pendenciaId,
			tipo: fim.status === "aberto" ? "chat_aberto" : "chat_falhou",
			dados: { chat: id, ...("erro" in fim ? { erro: fim.erro } : {}) },
		});
	});
}

export const concluirChat = (db: Db, id: string, link: string) =>
	terminar(db, id, { status: "aberto", link });

export const falharChat = (db: Db, id: string, erro: string) =>
	terminar(db, id, { status: "falhou", erro: erro.slice(0, 300) });

/** O worker caiu no meio: pode ter aberto, e abrir de novo gastaria em dobro. */
export async function falharChatsInterrompidos(db: Db): Promise<void> {
	const presos = await db
		.select({ id: chatMilagre.id })
		.from(chatMilagre)
		.where(eq(chatMilagre.status, "abrindo"));
	for (const { id } of presos)
		await falharChat(db, id, "Fui interrompido no meio. Confira no Milagre");
}

/** Reserva o próximo pedido, já com o que vai na primeira mensagem. */
export async function proximoChat(db: Db, agora: Date) {
	const velhos = await db
		.select({ id: chatMilagre.id })
		.from(chatMilagre)
		.where(
			and(
				eq(chatMilagre.status, "pedido"),
				lt(chatMilagre.criadoEm, new Date(agora.getTime() - VALIDADE_CHAT_MS)),
			),
		);
	for (const { id } of velhos)
		await falharChat(db, id, "O Mac não respondeu a tempo");

	const [c] = await db
		.select({ id: chatMilagre.id, p: pendencia, nome: pessoa.nome })
		.from(chatMilagre)
		.innerJoin(pendencia, eq(pendencia.id, chatMilagre.pendenciaId))
		.leftJoin(pessoa, eq(pessoa.id, pendencia.pessoaId))
		.where(eq(chatMilagre.status, "pedido"))
		.orderBy(asc(chatMilagre.criadoEm))
		.limit(1);
	if (!c) return null;
	await db
		.update(chatMilagre)
		.set({ status: "abrindo" })
		.where(eq(chatMilagre.id, c.id));
	return {
		id: c.id,
		pendencia: { ...c.p, pessoa: c.nome ?? c.p.remetente ?? "Desconhecido" },
	};
}
