import {
	concluirLeitura,
	falharLeitura,
	leituraDevida,
	listarContas,
} from "@decidas/core/central/estado-conector";
import {
	gravarConferencia,
	gravarIssues,
	lerMilagre,
} from "@decidas/core/central/milagre";
import type { Db } from "@decidas/core/db";
import {
	issuesSchema,
	lerCursor,
	planejarLinear,
	statusLinearSchema,
} from "@decidas/core/milagre";
import { log } from "../log.ts";
import { FalhaMilagre, type RodarMilagre, rodarMilagre } from "./cli.ts";

/*
 * Conector Linear (ADR 0008): lê as suas issues pelo Milagre, que já tem o
 * login. O Decidas não guarda token do Linear nem escreve nele.
 */

const INTERVALO_MS = 5 * 60_000;
const CONFERIR_MS = 5 * 60_000;
/** Com problema, confere mais vezes: abrir o Milagre costuma resolver. */
const CONFERIR_COM_ERRO_MS = 60_000;

const motivoDe = (e: unknown) =>
	e instanceof FalhaMilagre
		? e.message
		: "O Milagre mudou o formato da resposta";

export class ConectorLinear {
	readonly #rodar: RodarMilagre;

	constructor(rodar: RodarMilagre = rodarMilagre) {
		this.#rodar = rodar;
	}

	async ciclo(db: Db, agora = new Date()): Promise<void> {
		const m = await lerMilagre(db);
		if (!m.ligado) return;
		const espera = m.erro ? CONFERIR_COM_ERRO_MS : CONFERIR_MS;
		if (!m.conferidoEm || agora.getTime() - m.conferidoEm.getTime() >= espera)
			await this.#conferir(db, agora);

		for (const conta of await listarContas(db, "linear")) {
			const leitura = leituraDevida(
				conta,
				{ intervaloMs: INTERVALO_MS },
				agora,
			);
			if (!leitura) continue;
			try {
				const r = issuesSchema.parse(
					await this.#rodar(["linear", "issues"], {
						fresh: false,
						workspace: conta.contaId,
					}),
				);
				if ("error" in r) throw new FalhaMilagre(`Linear: ${r.error}`);
				// Sem o workspace pedido, o Milagre manda as issues de outro.
				if (r.workspace !== conta.contaId)
					throw new FalhaMilagre(
						"Esse workspace não está mais conectado no Milagre",
					);
				const plano = planejarLinear(lerCursor(leitura.cursor), r.issues);
				const feito = await concluirLeitura(
					db,
					leitura,
					{ cursor: JSON.stringify(plano.aFazer) },
					(tx) => gravarIssues(tx, conta, plano, agora, leitura.varredura),
				);
				if (feito && (feito.novas || feito.fechadas || leitura.varredura))
					log("linear.ciclo", { ...feito, issues: r.issues.length });
			} catch (e) {
				const motivo = motivoDe(e);
				log("linear.erro", {
					erro: (e instanceof Error ? e.message : String(e)).slice(0, 300),
				});
				await falharLeitura(
					db,
					leitura,
					{ motivo, precisaDeVoce: false },
					agora,
				);
			}
		}
	}

	/** O Milagre está aí? E quais workspaces ele enxerga? */
	async #conferir(db: Db, agora: Date): Promise<void> {
		try {
			const s = statusLinearSchema.parse(
				await this.#rodar(["linear", "status"]),
			);
			if (!s.connected)
				throw new FalhaMilagre("Falta conectar o Linear no Milagre");
			await gravarConferencia(
				db,
				{
					workspaces: s.workspaces.map((w) => ({
						id: w.id,
						nome: w.organization.name,
					})),
				},
				agora,
			);
		} catch (e) {
			log("milagre.erro", {
				erro: (e instanceof Error ? e.message : String(e)).slice(0, 300),
			});
			await gravarConferencia(db, { erro: motivoDe(e) }, agora);
		}
	}
}
