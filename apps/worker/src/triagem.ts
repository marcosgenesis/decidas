import type { MensagemRecebida } from "@decidas/core";
import type { Db } from "@decidas/core/db";
import { tabelas as t } from "@decidas/core/db";
import {
	cortarTrecho,
	LimiteAtingido,
	type PendenciaAbertaResumo,
	planejarTriagem,
	type Triador,
} from "@decidas/core/triagem";
import { and, asc, desc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { log } from "./log.ts";

/** Lote normal sai a cada 10 min; mensagem prioritária (VIP) sai no próximo tick. */
export const INTERVALO_LOTE_MS = 10 * 60 * 1000;
const TAMANHO_LOTE = 30;
const MAX_TENTATIVAS = 5;
/** Descartes recentes viram exemplos negativos no prompt. */
const EXEMPLOS_DESCARTADOS = 15;
/** Sem horário de reset conhecido, tenta de novo depois disso. */
const ESPERA_LIMITE_MS = 30 * 60 * 1000;

type LinhaFila = typeof t.filaTriagem.$inferSelect;

/** Mensagens na fila voltam do JSON com datas em string. */
function reviver(linha: LinhaFila): MensagemRecebida {
	const m = linha.mensagem as unknown as MensagemRecebida & {
		enviadaEm: string;
	};
	return { ...m, enviadaEm: new Date(m.enviadaEm) };
}

const chave = (fonte: string, conversaId: string) => `${fonte}:${conversaId}`;

/**
 * Um ciclo de triagem: pega o lote pronto da fila, chama a IA e grava o
 * resultado. Devolve quantas mensagens processou.
 */
export async function cicloTriagem(
	db: Db,
	triador: Triador,
	agora = new Date(),
): Promise<number> {
	const prontas = or(
		isNull(t.filaTriagem.aguardandoAte),
		lte(t.filaTriagem.aguardandoAte, agora),
	);
	const fila = await db
		.select()
		.from(t.filaTriagem)
		.where(prontas)
		.orderBy(desc(t.filaTriagem.prioritaria), asc(t.filaTriagem.criadoEm))
		.limit(TAMANHO_LOTE);
	if (fila.length === 0) return 0;

	const temPrioritaria = fila.some((f) => f.prioritaria);
	const maisAntiga = Math.min(...fila.map((f) => f.criadoEm.getTime()));
	if (!temPrioritaria && agora.getTime() - maisAntiga < INTERVALO_LOTE_MS)
		return 0;

	const abertas = await db
		.select({
			id: t.pendencia.id,
			titulo: t.pendencia.titulo,
			fonte: t.pendencia.fonte,
			conversaId: t.pendencia.conversaId,
			remetente: t.pendencia.remetente,
			nome: t.pessoa.nome,
		})
		.from(t.pendencia)
		.leftJoin(t.pessoa, eq(t.pessoa.id, t.pendencia.pessoaId))
		.where(inArray(t.pendencia.status, ["aberta", "adiada", "suspeita"]));

	const pendenciasAbertas: PendenciaAbertaResumo[] = abertas.map((p) => ({
		id: p.id,
		titulo: p.titulo,
		pessoa: p.nome ?? p.remetente,
		conversa: chave(p.fonte, p.conversaId),
	}));
	const descartadas = await db
		.select({ titulo: t.pendencia.titulo, trecho: t.pendencia.trecho })
		.from(t.pendencia)
		.where(eq(t.pendencia.status, "descartada"))
		.orderBy(sql`${t.pendencia.resolvidaEm} desc nulls last`)
		.limit(EXEMPLOS_DESCARTADOS);
	const mensagens = fila.map(reviver);
	const ids = fila.map((f) => f.id);

	let resultado: Awaited<ReturnType<Triador["triar"]>>;
	try {
		resultado = await triador.triar({
			referencia: agora,
			pendenciasAbertas,
			descartadas,
			mensagens,
		});
	} catch (e) {
		if (e instanceof LimiteAtingido) {
			const ate = e.ateAprox ?? new Date(agora.getTime() + ESPERA_LIMITE_MS);
			await db
				.update(t.filaTriagem)
				.set({ aguardandoAte: ate })
				.where(inArray(t.filaTriagem.id, ids));
			log("triagem.limite", { ate: ate.toISOString(), mensagens: ids.length });
			return 0;
		}
		await falhou(db, fila, agora, e);
		return 0;
	}

	const plano = planejarTriagem(
		resultado,
		mensagens,
		new Set(abertas.map((p) => p.id)),
	);

	// Liga a Pendência à Pessoa cadastrada com aquele contato na Fonte.
	// Promessa sua numa conversa privada pertence à outra pessoa.
	const contato = (m: MensagemRecebida) =>
		m.doUsuario ? m.interlocutor?.id : m.deId;
	const contatos = plano.novas.flatMap((n) => contato(n.mensagem) ?? []);
	const pessoas = new Map<string, string>();
	if (contatos.length > 0) {
		const linhas = await db
			.select()
			.from(t.pessoaContato)
			.where(inArray(t.pessoaContato.identificador, contatos));
		for (const l of linhas)
			pessoas.set(chave(l.fonte, l.identificador), l.pessoaId);
	}

	await db.transaction(async (tx) => {
		for (const n of plano.novas) {
			const [p] = await tx
				.insert(t.pendencia)
				.values({
					tipo: n.tipo,
					titulo: n.titulo,
					trecho: n.trecho,
					fonte: n.mensagem.origem.fonte,
					conversaId: n.mensagem.origem.conversaId,
					mensagemId: n.mensagem.origem.mensagemId,
					remetente: n.mensagem.doUsuario
						? (n.mensagem.interlocutor?.nome ?? null)
						: n.mensagem.de,
					pessoaId:
						pessoas.get(
							chave(n.mensagem.origem.fonte, contato(n.mensagem) ?? ""),
						) ?? null,
					contatoId: contato(n.mensagem) ?? null,
					emGrupo: n.mensagem.emGrupo,
					link: n.mensagem.link ?? null,
					canal: n.mensagem.assunto ?? null,
					prazo: n.prazo,
					rascunhos: n.rascunhos,
					criadaEm: n.mensagem.enviadaEm,
				})
				.onConflictDoNothing()
				.returning({ id: t.pendencia.id });
			if (p)
				await tx.insert(t.evento).values({
					pendenciaId: p.id,
					tipo: "criada",
					dados: { tipo: n.tipo },
				});
		}
		for (const c of plano.cobrancas) {
			await tx
				.update(t.pendencia)
				.set({ cobrancas: sql`${t.pendencia.cobrancas} + 1` })
				.where(eq(t.pendencia.id, c.pendenciaId));
			await tx.insert(t.evento).values({
				pendenciaId: c.pendenciaId,
				tipo: "cobranca",
				dados: { trecho: cortarTrecho(c.mensagem.texto) },
			});
		}
		for (const s of plano.suspeitas) {
			await tx
				.update(t.pendencia)
				.set({
					status: "suspeita",
					respostaSuspeita: cortarTrecho(s.mensagem.texto),
				})
				.where(
					and(
						eq(t.pendencia.id, s.pendenciaId),
						inArray(t.pendencia.status, ["aberta", "adiada"]),
					),
				);
		}
		if (plano.recusados.length > 0) {
			await tx.insert(t.evento).values({
				tipo: "triagem.recusados",
				dados: { recusados: plano.recusados },
			});
		}
		await tx.delete(t.filaTriagem).where(inArray(t.filaTriagem.id, ids));
	});

	log("triagem.lote", {
		mensagens: ids.length,
		novas: plano.novas.length,
		cobrancas: plano.cobrancas.length,
		suspeitas: plano.suspeitas.length,
		recusados: plano.recusados.length,
	});
	return ids.length;
}

/** Falha comum: recua exponencialmente; depois de várias, desiste e registra. */
async function falhou(db: Db, fila: LinhaFila[], agora: Date, e: unknown) {
	const erro = e instanceof Error ? e.message : String(e);
	log("triagem.falha", { erro: erro.slice(0, 300), mensagens: fila.length });
	for (const f of fila) {
		const tentativas = f.tentativas + 1;
		if (tentativas >= MAX_TENTATIVAS) {
			await db.transaction(async (tx) => {
				await tx
					.update(t.mensagemVista)
					.set({ descartadaPor: "falha-triagem" })
					.where(
						and(
							eq(t.mensagemVista.fonte, f.fonte),
							eq(t.mensagemVista.mensagemId, f.mensagemId),
						),
					);
				await tx.delete(t.filaTriagem).where(eq(t.filaTriagem.id, f.id));
			});
			continue;
		}
		const espera = 2 ** tentativas * 60 * 1000;
		await db
			.update(t.filaTriagem)
			.set({ tentativas, aguardandoAte: new Date(agora.getTime() + espera) })
			.where(eq(t.filaTriagem.id, f.id));
	}
}
