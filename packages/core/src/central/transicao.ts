import type { StatusPendencia } from "../dominio.ts";
import { ATRASO_ENVIO_MS, type Comando } from "./tipos.ts";

export interface Transicao {
	novoStatus: StatusPendencia;
	adiadaAte: Date | null;
	/** A ação fala com alguém na Fonte e só sai depois do atraso. */
	executarApos: Date;
	resolvida: boolean;
}

const DE_ABERTA: ReadonlySet<StatusPendencia> = new Set(["aberta", "adiada"]);

export class TransicaoInvalida extends Error {
	constructor(cmd: Comando["tipo"], status: StatusPendencia) {
		super(`Não dá pra ${cmd} uma Pendência ${status}`);
		this.name = "TransicaoInvalida";
	}
}

/** Regra única de mudança de estado, usada pelos dois repositórios. */
export function transicao(
	cmd: Comando,
	atual: StatusPendencia,
	agora: Date,
): Transicao {
	const imediato = { adiadaAte: null, executarApos: agora };
	const exige = (permitidos: ReadonlySet<StatusPendencia>) => {
		if (!permitidos.has(atual)) throw new TransicaoInvalida(cmd.tipo, atual);
	};
	switch (cmd.tipo) {
		case "responder":
			exige(DE_ABERTA);
			return {
				novoStatus: "feita",
				adiadaAte: null,
				executarApos: new Date(agora.getTime() + ATRASO_ENVIO_MS),
				resolvida: true,
			};
		case "adiar": {
			exige(DE_ABERTA);
			const ate = new Date(cmd.ate);
			if (Number.isNaN(ate.getTime()) || ate <= agora)
				throw new Error("Adiamento precisa ser no futuro");
			return {
				novoStatus: "adiada",
				adiadaAte: ate,
				executarApos: agora,
				resolvida: false,
			};
		}
		case "feito":
			exige(DE_ABERTA);
			return { ...imediato, novoStatus: "feita", resolvida: true };
		case "descartar":
			exige(DE_ABERTA);
			return { ...imediato, novoStatus: "descartada", resolvida: true };
		case "confirmar_resolucao":
			exige(new Set(["suspeita"]));
			return { ...imediato, novoStatus: "feita", resolvida: true };
		case "reabrir":
			exige(new Set(["suspeita"]));
			return { ...imediato, novoStatus: "aberta", resolvida: false };
	}
}

/** Adiamento vencido volta pra fila sem precisar de job. */
export function estaNaFila(
	status: StatusPendencia,
	adiadaAte: Date | null,
	agora: Date,
): boolean {
	return (
		status === "aberta" ||
		(status === "adiada" && adiadaAte !== null && adiadaAte <= agora)
	);
}
