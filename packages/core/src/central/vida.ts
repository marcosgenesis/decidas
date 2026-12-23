import { and, asc, eq, lte } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { acao, evento, mensagemVista, pendencia } from "../db/schema.ts";
import type { StatusPendencia, TipoFonte } from "../dominio.ts";
import { gravarAceito } from "./rastro.ts";
import {
	AcaoNaoDesfeita,
	type Comando,
	PendenciaNaoEncontrada,
	type ResultadoComando,
} from "./tipos.ts";
import type { Toque } from "./toque.ts";
import { estadoAnterior, exigirDesfazivel, transicao } from "./transicao.ts";

/*
 * A vida da Pendência: depois de criada, todo status muda por aqui, junto com a
 * ação, o evento e o que é preciso para voltar atrás, na mesma transação.
 *
 * Envio: pendente → enviando → executada | falhou | incerta. "enviando" é
 * gravado antes de falar com a Fonte; se o worker cair no meio, a resposta
 * vira "incerta" e a Pendência volta pra fila, sem reenviar.
 *
 * Ordem das travas: Pendência, depois ação.
 */

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type LinhaPendencia = typeof pendencia.$inferSelect;

/** Falhas em que é certo que nada saiu são tentadas de novo por este tempo. */
export const JANELA_RETENTATIVA_MS = 15 * 60 * 1000;
const MOTIVO_INTERROMPIDO = "o envio foi interrompido";

async function travar(tx: Tx, id: string): Promise<LinhaPendencia> {
	const [p] = await tx
		.select()
		.from(pendencia)
		.where(eq(pendencia.id, id))
		.for("update");
	if (!p) throw new PendenciaNaoEncontrada(id);
	return p;
}

/** Única escrita de status em `pendencia`. */
async function mudar(
	tx: Tx,
	id: string,
	m: {
		status: StatusPendencia;
		versao: number;
		adiadaAte?: Date | null;
		resolvidaEm?: Date | null;
		respostaSuspeita?: string;
	},
) {
	await tx
		.update(pendencia)
		.set({ adiadaAte: null, resolvidaEm: null, ...m })
		.where(eq(pendencia.id, id));
}

/** O usuário age sobre a Pendência. Só "responder" ainda vai falar com a Fonte. */
export function agir(
	db: Db,
	cmd: Comando,
	agora: Date,
	toque?: Toque,
): Promise<ResultadoComando> {
	return db.transaction(async (tx) => {
		const p = await travar(tx, cmd.pendenciaId);
		const t = transicao(cmd, p.status, agora);
		const versao = p.versao + 1;
		await mudar(tx, p.id, {
			status: t.novoStatus,
			versao,
			adiadaAte: t.adiadaAte,
			resolvidaEm: t.resolvida ? agora : null,
		});
		const responde = cmd.tipo === "responder";
		const [a] = await tx
			.insert(acao)
			.values({
				pendenciaId: p.id,
				tipo: cmd.tipo,
				status: responde ? "pendente" : "executada",
				texto: responde ? cmd.texto : null,
				adiarAte: t.adiadaAte,
				statusAnterior: p.status,
				adiadaAteAnterior: p.adiadaAte,
				versao,
				executarApos: t.executarApos,
				executadaEm: responde ? null : agora,
			})
			.returning({ id: acao.id });
		if (!a) throw new Error("falha ao registrar a ação");
		// Juntos, pra não somar mais uma ida ao banco em cada clique.
		await Promise.all([
			tx.insert(evento).values({
				pendenciaId: p.id,
				tipo: cmd.tipo,
				dados: { acaoId: a.id, versao },
			}),
			toque &&
				gravarAceito(
					tx,
					toque,
					{ tipo: cmd.tipo, pendenciaId: p.id, acaoId: a.id },
					{ status: p.status, versao: p.versao },
				),
		]);
		return { acaoId: a.id, desfazerAte: t.executarApos.toISOString() };
	});
}

/** Volta ao estado de antes da ação, se ela ainda for a última mudança. */
export function desfazer(
	db: Db,
	acaoId: string,
	agora: Date,
	toque?: Toque,
): Promise<void> {
	return db.transaction(async (tx) => {
		const [alvo] = await tx
			.select({ pendenciaId: acao.pendenciaId })
			.from(acao)
			.where(eq(acao.id, acaoId));
		if (!alvo) throw new AcaoNaoDesfeita("Ação não encontrada");
		const p = await travar(tx, alvo.pendenciaId);
		const [a] = await tx
			.select()
			.from(acao)
			.where(eq(acao.id, acaoId))
			.for("update");
		if (!a) throw new AcaoNaoDesfeita("Ação não encontrada");
		exigirDesfazivel(a, p.versao, agora);
		// Volta a versão também: a ação de antes passa a ser a última de novo.
		const versao = Math.max(0, a.versao - 1);
		await mudar(tx, p.id, { ...estadoAnterior(a), versao });
		await tx.update(acao).set({ status: "desfeita" }).where(eq(acao.id, a.id));
		await Promise.all([
			tx.insert(evento).values({
				pendenciaId: p.id,
				tipo: "desfeito",
				dados: { acaoId: a.id, versao },
			}),
			toque &&
				gravarAceito(
					tx,
					toque,
					{ tipo: "desfazer", pendenciaId: p.id, acaoId: a.id },
					{ status: p.status, versao: p.versao },
				),
		]);
	});
}

/**
 * O usuário respondeu por fora: vira Resolução Suspeita. Se a Pendência já
 * mudou enquanto a triagem pensava, não faz nada e devolve false.
 */
export async function suspeitar(
	tx: Tx,
	pendenciaId: string,
	resposta: string,
): Promise<boolean> {
	const p = await travar(tx, pendenciaId);
	if (p.status !== "aberta" && p.status !== "adiada") return false;
	const versao = p.versao + 1;
	await mudar(tx, p.id, {
		status: "suspeita",
		versao,
		respostaSuspeita: resposta,
	});
	await tx
		.insert(evento)
		.values({ pendenciaId: p.id, tipo: "suspeita", dados: { versao } });
	return true;
}

/**
 * A Fonte diz que acabou (a issue saiu de "a fazer"). É fato, não palpite como
 * na Resolução Suspeita, então fecha sem perguntar. Se você já resolveu, nada
 * muda e devolve false.
 */
export async function fecharPelaFonte(
	tx: Tx,
	pendenciaId: string,
	agora: Date,
): Promise<boolean> {
	const p = await travar(tx, pendenciaId);
	if (p.status === "feita" || p.status === "descartada") return false;
	const versao = p.versao + 1;
	await mudar(tx, p.id, { status: "feita", versao, resolvidaEm: agora });
	await tx
		.insert(evento)
		.values({ pendenciaId: p.id, tipo: "fechada_na_fonte", dados: { versao } });
	return true;
}

export interface Envio {
	acaoId: string;
	fonte: TipoFonte;
	conversaId: string;
	/** Mensagem que está sendo respondida. */
	mensagemId: string;
	texto: string;
}

/**
 * Reserva a próxima Resposta cuja janela de Desfazer passou. A partir daqui o
 * Desfazer recusa; quem chamou precisa concluir ou falhar o envio.
 */
export function iniciarEnvio(db: Db, agora: Date): Promise<Envio | null> {
	return db.transaction(async (tx) => {
		const [l] = await tx
			.select({
				a: acao,
				fonte: pendencia.fonte,
				conversaId: pendencia.conversaId,
				mensagemId: pendencia.mensagemId,
			})
			.from(acao)
			.innerJoin(pendencia, eq(pendencia.id, acao.pendenciaId))
			.where(
				and(
					eq(acao.tipo, "responder"),
					eq(acao.status, "pendente"),
					lte(acao.executarApos, agora),
				),
			)
			.orderBy(asc(acao.executarApos))
			.limit(1)
			.for("update", { of: acao, skipLocked: true });
		if (!l) return null;
		await tx
			.update(acao)
			.set({
				status: "enviando",
				primeiraTentativaEm: l.a.primeiraTentativaEm ?? agora,
			})
			.where(eq(acao.id, l.a.id));
		// As novas tentativas já aparecem pelo motivo de cada falha.
		if (!l.a.primeiraTentativaEm)
			await tx.insert(evento).values({
				pendenciaId: l.a.pendenciaId,
				tipo: "envio_iniciado",
				dados: { acaoId: l.a.id },
			});
		return {
			acaoId: l.a.id,
			fonte: l.fonte,
			conversaId: l.conversaId,
			mensagemId: l.mensagemId,
			texto: l.a.texto?.trim() ?? "",
		};
	});
}

/** A Fonte confirmou: registra e marca a mensagem como vista (não volta pela triagem). */
export function concluirEnvio(
	db: Db,
	envio: Envio,
	mensagemId: string,
	agora: Date,
): Promise<void> {
	return db.transaction(async (tx) => {
		const [a] = await tx
			.update(acao)
			.set({ status: "executada", executadaEm: agora, erro: null })
			.where(and(eq(acao.id, envio.acaoId), eq(acao.status, "enviando")))
			.returning({ pendenciaId: acao.pendenciaId });
		if (!a) throw new Error(`envio ${envio.acaoId} não estava em andamento`);
		await tx
			.insert(mensagemVista)
			.values({
				fonte: envio.fonte,
				mensagemId,
				conversaId: envio.conversaId,
				hash: "enviada-pelo-decidas",
			})
			.onConflictDoNothing();
		await tx.insert(evento).values({
			pendenciaId: a.pendenciaId,
			tipo: "enviada",
			dados: { acaoId: envio.acaoId, mensagemId },
		});
	});
}

/**
 * Por que o envio não foi confirmado:
 * - `temporaria`: certo que não saiu; vale tentar de novo.
 * - `definitiva`: certo que não saiu; tentar de novo não adianta.
 * - `incerta`: pode ter saído.
 */
export type TipoFalha = "temporaria" | "definitiva" | "incerta";

/** Tenta de novo mais tarde ou devolve a Pendência pra fila com o motivo. */
export function falharEnvio(
	db: Db,
	acaoId: string,
	falha: { tipo: TipoFalha; motivo: string },
	agora: Date,
): Promise<"retentar" | "devolvida"> {
	return db.transaction(async (tx) => {
		const [alvo] = await tx
			.select({ pendenciaId: acao.pendenciaId })
			.from(acao)
			.where(eq(acao.id, acaoId));
		if (!alvo) throw new Error(`ação ${acaoId} não encontrada`);
		const p = await travar(tx, alvo.pendenciaId);
		const [a] = await tx
			.select()
			.from(acao)
			.where(and(eq(acao.id, acaoId), eq(acao.status, "enviando")))
			.for("update");
		if (!a) throw new Error(`envio ${acaoId} não estava em andamento`);

		const erro = falha.motivo.slice(0, 300);
		const desde = a.primeiraTentativaEm ?? agora;
		if (
			falha.tipo === "temporaria" &&
			agora.getTime() - desde.getTime() <= JANELA_RETENTATIVA_MS
		) {
			await tx
				.update(acao)
				.set({ status: "pendente" })
				.where(eq(acao.id, a.id));
			await tx.insert(evento).values({
				pendenciaId: p.id,
				tipo: "envio_adiado",
				dados: { acaoId: a.id, erro },
			});
			return "retentar";
		}

		const incerta = falha.tipo === "incerta";
		await tx
			.update(acao)
			.set({ status: incerta ? "incerta" : "falhou", erro })
			.where(eq(acao.id, a.id));
		// Sempre "aberta", mesmo que estivesse adiada: a falha precisa ser vista.
		const versao = p.versao + 1;
		await mudar(tx, p.id, { status: "aberta", versao });
		await tx.insert(evento).values({
			pendenciaId: p.id,
			tipo: incerta ? "envio_incerto" : "envio_falhou",
			dados: { acaoId: a.id, erro, versao },
		});
		return "devolvida";
	});
}

/**
 * Envios que ficaram pela metade (o worker caiu ou não conseguiu gravar).
 * Só pode ser chamado quando nenhum envio está em andamento.
 */
export async function devolverInterrompidos(
	db: Db,
	agora: Date,
): Promise<number> {
	const presos = await db
		.select({ id: acao.id })
		.from(acao)
		.where(eq(acao.status, "enviando"));
	for (const { id } of presos)
		await falharEnvio(
			db,
			id,
			{ tipo: "incerta", motivo: MOTIVO_INTERROMPIDO },
			agora,
		);
	return presos.length;
}
