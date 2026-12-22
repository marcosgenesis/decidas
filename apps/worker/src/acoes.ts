import type { TipoFonte } from "@decidas/core";
import type { Db } from "@decidas/core/db";
import { tabelas as t } from "@decidas/core/db";
import { and, asc, eq, lte } from "drizzle-orm";
import { log } from "./log.ts";

/*
 * Executa as Respostas confirmadas na Central depois da janela de Desfazer.
 * A ação fica travada (FOR UPDATE) enquanto envia: o Desfazer espera e,
 * passada a janela, já recusa — então nunca sai mensagem desfeita, e uma
 * ação nunca é enviada duas vezes.
 */

/** Erro que não melhora tentando de novo (sem permissão, bloqueado, sem conector). */
export class EnvioImpossivel extends Error {}

export interface Enviador {
	enviar(
		conversaId: string,
		mensagemId: string,
		texto: string,
	): Promise<{ mensagemId: string }>;
}

/** Falhas de rede são re-tentadas por este tempo antes de devolver a Pendência. */
const JANELA_RETENTATIVA_MS = 15 * 60 * 1000;
const MAX_POR_CICLO = 5;

type Desfecho = "vazio" | "enviada" | "falhou" | "retentar";

export async function cicloAcoes(
	db: Db,
	enviadores: Partial<Record<TipoFonte, Enviador>>,
	agora = new Date(),
): Promise<number> {
	let enviadas = 0;
	for (let i = 0; i < MAX_POR_CICLO; i++) {
		const d = await executarProxima(db, enviadores, agora);
		if (d === "vazio" || d === "retentar") break;
		if (d === "enviada") enviadas++;
	}
	return enviadas;
}

function executarProxima(
	db: Db,
	enviadores: Partial<Record<TipoFonte, Enviador>>,
	agora: Date,
): Promise<Desfecho> {
	return db.transaction(async (tx): Promise<Desfecho> => {
		const [linha] = await tx
			.select({
				acao: t.acao,
				fonte: t.pendencia.fonte,
				conversaId: t.pendencia.conversaId,
				mensagemId: t.pendencia.mensagemId,
			})
			.from(t.acao)
			.innerJoin(t.pendencia, eq(t.pendencia.id, t.acao.pendenciaId))
			.where(
				and(
					eq(t.acao.tipo, "responder"),
					eq(t.acao.status, "pendente"),
					lte(t.acao.executarApos, agora),
				),
			)
			.orderBy(asc(t.acao.executarApos))
			.limit(1)
			.for("update", { of: t.acao, skipLocked: true });
		if (!linha) return "vazio";
		const { acao: a, fonte } = linha;

		try {
			const enviador = enviadores[fonte];
			if (!enviador)
				throw new EnvioImpossivel(`envio pelo ${fonte} ainda não disponível`);
			const texto = a.texto?.trim();
			if (!texto) throw new EnvioImpossivel("resposta vazia");

			const enviada = await enviador.enviar(
				linha.conversaId,
				linha.mensagemId,
				texto,
			);
			await tx
				.update(t.acao)
				.set({ status: "executada", executadaEm: new Date(), erro: null })
				.where(eq(t.acao.id, a.id));
			// Marca como vista pra própria resposta não voltar pela triagem.
			await tx
				.insert(t.mensagemVista)
				.values({
					fonte,
					mensagemId: enviada.mensagemId,
					conversaId: linha.conversaId,
					hash: "enviada-pelo-decidas",
				})
				.onConflictDoNothing();
			await tx.insert(t.evento).values({
				pendenciaId: a.pendenciaId,
				tipo: "enviada",
				dados: { acaoId: a.id },
			});
			log("acao.enviada", { acaoId: a.id, fonte });
			return "enviada";
		} catch (e) {
			const erro = e instanceof Error ? e.message : String(e);
			const venceu =
				agora.getTime() - a.executarApos.getTime() > JANELA_RETENTATIVA_MS;
			if (!(e instanceof EnvioImpossivel) && !venceu) {
				log("acao.retentar", { acaoId: a.id, erro: erro.slice(0, 200) });
				return "retentar";
			}
			// Devolve a Pendência para a fila com o motivo.
			await tx
				.update(t.acao)
				.set({ status: "falhou", erro: erro.slice(0, 300) })
				.where(eq(t.acao.id, a.id));
			await tx
				.update(t.pendencia)
				.set({ status: a.statusAnterior, resolvidaEm: null })
				.where(eq(t.pendencia.id, a.pendenciaId));
			await tx.insert(t.evento).values({
				pendenciaId: a.pendenciaId,
				tipo: "envio_falhou",
				dados: { acaoId: a.id, erro: erro.slice(0, 300) },
			});
			log("acao.falhou", { acaoId: a.id, fonte, erro: erro.slice(0, 200) });
			return "falhou";
		}
	});
}
