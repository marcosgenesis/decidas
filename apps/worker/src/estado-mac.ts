import type { ContaConector } from "@decidas/core/central/estado-conector";
import type { EstadoWorker, ProblemaDeFonte } from "@decidas/core/mac";

/*
 * O que o app do Mac mostra no menu, tirado do que o worker fez de verdade.
 * Pausa aqui é do Mac inteiro e só para a leitura: Respostas já confirmadas
 * continuam saindo. A pausa por Conector (na Central) segue no banco.
 */

export class EstadoDoMac {
	pausado: boolean;
	lendo = false;
	ultimaLeituraEm: Date | null = null;
	problemas: ProblemaDeFonte[] = [];

	constructor(pausado = false) {
		this.pausado = pausado;
	}

	estado(): EstadoWorker {
		return {
			pausado: this.pausado,
			lendo: this.lendo,
			ultimaLeituraEm: this.ultimaLeituraEm?.toISOString() ?? null,
			problemas: this.problemas,
		};
	}
}

/** Contas paradas que precisam do usuário; pausada na Central não é problema. */
export function problemasDasContas(contas: ContaConector[]): ProblemaDeFonte[] {
	return contas
		.filter((c) => c.precisaDeVoce && !c.pausada)
		.map((c) => ({
			fonte: c.fonte,
			motivo: c.erro ?? "Precisa de você",
		}));
}
