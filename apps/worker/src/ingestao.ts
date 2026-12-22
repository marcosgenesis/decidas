import { createHash } from "node:crypto";
import type { MensagemRecebida, TipoFonte } from "@decidas/core";
import type { Tx } from "@decidas/core/central/vida";
import type { Db } from "@decidas/core/db";
import { tabelas as t } from "@decidas/core/db";
import { prefiltrar } from "@decidas/core/triagem";
import { and, eq, inArray } from "drizzle-orm";

/*
 * Ingestão comum a todos os Conectores: deduplica, passa pelo pré-filtro e
 * põe na fila de triagem. Só o que passa fica registrado em mensagem_vista
 * (sem corpo, ADR 0003); descartes só entram na contagem do log.
 */

const LOTE_CONSULTA = 500;

export interface ResultadoIngestao {
	recebidas: number;
	repetidas: number;
	enfileiradas: number;
	prioritarias: number;
	descartes: Record<string, number>;
}

const hash = (texto: string) =>
	createHash("sha256").update(texto).digest("hex").slice(0, 32);

function partes<T>(xs: T[], n: number): T[][] {
	const r: T[][] = [];
	for (let i = 0; i < xs.length; i += n) r.push(xs.slice(i, i + n));
	return r;
}

/** Contatos VIP da Fonte (identificador na Fonte). */
export async function contatosVip(db: Db | Tx, fonte: TipoFonte) {
	const linhas = await db
		.select({ id: t.pessoaContato.identificador })
		.from(t.pessoaContato)
		.innerJoin(t.pessoa, eq(t.pessoa.id, t.pessoaContato.pessoaId))
		.where(and(eq(t.pessoaContato.fonte, fonte), eq(t.pessoa.vip, true)));
	return new Set(linhas.map((l) => l.id));
}

export async function ingerir(
	db: Db | Tx,
	fonte: TipoFonte,
	mensagens: MensagemRecebida[],
	/** Varredura Inicial: não espera a janela do lote para triar. */
	opcoes: { imediata?: boolean } = {},
): Promise<ResultadoIngestao> {
	const r: ResultadoIngestao = {
		recebidas: mensagens.length,
		repetidas: 0,
		enfileiradas: 0,
		prioritarias: 0,
		descartes: {},
	};
	if (mensagens.length === 0) return r;

	const [abertas, ignoradas, vips] = await Promise.all([
		db
			.selectDistinct({
				fonte: t.pendencia.fonte,
				conversaId: t.pendencia.conversaId,
			})
			.from(t.pendencia)
			.where(inArray(t.pendencia.status, ["aberta", "adiada", "suspeita"])),
		db
			.select({
				fonte: t.conversaIgnorada.fonte,
				id: t.conversaIgnorada.conversaId,
			})
			.from(t.conversaIgnorada),
		contatosVip(db, fonte),
	]);
	const ctx = {
		conversasComPendencia: new Set(
			abertas.map((a) => `${a.fonte}:${a.conversaId}`),
		),
		conversasIgnoradas: new Set(ignoradas.map((i) => `${i.fonte}:${i.id}`)),
	};

	const passam: MensagemRecebida[] = [];
	for (const m of mensagens) {
		const v = prefiltrar(m, ctx);
		if (v.passa) passam.push(m);
		else r.descartes[v.motivo] = (r.descartes[v.motivo] ?? 0) + 1;
	}

	const vistas = new Set<string>();
	for (const ids of partes(
		passam.map((m) => m.origem.mensagemId),
		LOTE_CONSULTA,
	)) {
		const linhas = await db
			.select({ id: t.mensagemVista.mensagemId })
			.from(t.mensagemVista)
			.where(
				and(
					eq(t.mensagemVista.fonte, fonte),
					inArray(t.mensagemVista.mensagemId, ids),
				),
			);
		for (const l of linhas) vistas.add(l.id);
	}
	const novas = passam.filter((m) => !vistas.has(m.origem.mensagemId));
	r.repetidas = passam.length - novas.length;
	if (novas.length === 0) return r;

	await db.transaction(async (tx) => {
		for (const lote of partes(novas, LOTE_CONSULTA)) {
			await tx
				.insert(t.mensagemVista)
				.values(
					lote.map((m) => ({
						fonte,
						mensagemId: m.origem.mensagemId,
						conversaId: m.origem.conversaId,
						hash: hash(m.texto),
					})),
				)
				.onConflictDoNothing();
			await tx
				.insert(t.filaTriagem)
				.values(
					lote.map((m) => {
						const prioritaria =
							!!opcoes.imediata || (!!m.deId && vips.has(m.deId));
						if (prioritaria) r.prioritarias++;
						return {
							fonte,
							mensagemId: m.origem.mensagemId,
							mensagem: m as unknown as Record<string, unknown>,
							prioritaria,
						};
					}),
				)
				.onConflictDoNothing();
		}
	});
	r.enfileiradas = novas.length;
	return r;
}
