import type { StatusAcao, StatusPendencia } from "../dominio.ts";
import { AcaoNaoDesfeita, ATRASO_ENVIO_MS, type Comando } from "./tipos.ts";

export interface Transicao {
	novoStatus: StatusPendencia;
	adiadaAte: Date | null;
	/** A ação fala com alguém na Fonte e só sai depois do atraso. */
	executarApos: Date;
	resolvida: boolean;
}

/**
 * Inclui "suspeita": a triagem pode suspeitar enquanto o cartão está na sua
 * tela, e o que você decidiu vale mais que o palpite dela.
 */
const POR_RESOLVER: ReadonlySet<StatusPendencia> = new Set([
	"aberta",
	"adiada",
	"suspeita",
]);

const JA_ESTA: Record<StatusPendencia, string> = {
	aberta: "está aberta",
	adiada: "está adiada",
	suspeita: "está esperando você confirmar se resolveu",
	feita: "já foi resolvida",
	descartada: "já foi descartada",
};

export class TransicaoInvalida extends Error {
	constructor(status: StatusPendencia) {
		super(`Essa Pendência ${JA_ESTA[status]}.`);
		this.name = "TransicaoInvalida";
	}
}

/** O que cada comando faz com o status. Quem grava é `vida.ts` (ou a demonstração). */
export function transicao(
	cmd: Comando,
	atual: StatusPendencia,
	agora: Date,
): Transicao {
	const imediato = { adiadaAte: null, executarApos: agora };
	const exige = (permitidos: ReadonlySet<StatusPendencia>) => {
		if (!permitidos.has(atual)) throw new TransicaoInvalida(atual);
	};
	switch (cmd.tipo) {
		case "responder":
			exige(POR_RESOLVER);
			return {
				novoStatus: "feita",
				adiadaAte: null,
				executarApos: new Date(agora.getTime() + ATRASO_ENVIO_MS),
				resolvida: true,
			};
		case "adiar": {
			exige(POR_RESOLVER);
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
			exige(POR_RESOLVER);
			return { ...imediato, novoStatus: "feita", resolvida: true };
		case "descartar":
			exige(POR_RESOLVER);
			return { ...imediato, novoStatus: "descartada", resolvida: true };
		case "confirmar_resolucao":
			exige(new Set(["suspeita"]));
			return { ...imediato, novoStatus: "feita", resolvida: true };
		case "reabrir":
			exige(new Set(["suspeita"]));
			return { ...imediato, novoStatus: "aberta", resolvida: false };
	}
}

/** Recusa o Desfazer de resposta que já saiu ou de ação que não é a última mudança. */
export function exigirDesfazivel(
	a: {
		tipo: Comando["tipo"];
		status: StatusAcao;
		executarApos: Date;
		versao: number;
	},
	versaoAtual: number,
	agora: Date,
): void {
	if (a.status === "desfeita")
		throw new AcaoNaoDesfeita("Essa ação já foi desfeita");
	if (a.status === "falhou" || a.status === "incerta")
		throw new AcaoNaoDesfeita("A Pendência já voltou pra fila");
	if (
		a.tipo === "responder" &&
		(a.status !== "pendente" || a.executarApos <= agora)
	)
		throw new AcaoNaoDesfeita("A resposta já foi enviada");
	if (a.versao !== versaoAtual)
		throw new AcaoNaoDesfeita("Essa Pendência mudou depois disso");
}

/** Estado de antes da ação. Adiada sem data sumiria da Central: volta aberta. */
export function estadoAnterior(a: {
	statusAnterior: StatusPendencia;
	adiadaAteAnterior: Date | null;
}): { status: StatusPendencia; adiadaAte: Date | null } {
	if (a.statusAnterior !== "adiada")
		return { status: a.statusAnterior, adiadaAte: null };
	return a.adiadaAteAnterior
		? { status: "adiada", adiadaAte: a.adiadaAteAnterior }
		: { status: "aberta", adiadaAte: null };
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
