import type { Toque } from "./toque.ts";

/*
 * A opção "Usar o Milagre" (ADR 0008) como a Central vê. Ela só pede; quem fala
 * com o Milagre é o worker, no Mac.
 */

export interface MilagreVM {
	ligado: boolean;
	/** Ligado, e o Mac ainda não respondeu. */
	conferindo: boolean;
	erro: string | null;
	/** Workspaces do Linear que o Milagre enxerga e você ainda não lê. */
	disponiveis: { id: string; nome: string }[];
}

export type ComandoMilagre =
	| { tipo: "ligar"; ligado: boolean }
	| { tipo: "ler_workspace"; id: string }
	| { tipo: "abrir_chat"; pendenciaId: string };

export interface RepoMilagre {
	executarMilagre(
		cmd: ComandoMilagre,
		agora: Date,
		toque?: Toque,
	): Promise<void>;
}

export class MilagreRecusou extends Error {
	constructor(motivo: string) {
		super(motivo);
		this.name = "MilagreRecusou";
	}
}

export const MILAGRE_DESLIGADO =
	"O Milagre está desligado. Ligue em Conectores.";
