import { randomBytes } from "node:crypto";

/*
 * Código de conferência da ligação (ex.: R7K-Q2M). Aparece no app e no
 * navegador só pra pessoa comparar; nunca vai no link e não aprova nada.
 * Sem I, L, O, 0 e 1, que se confundem.
 */

export const ALFABETO = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const TAMANHO = 6;

export function gerarCodigo(aleatorio = randomBytes): string {
	const limite = 256 - (256 % ALFABETO.length);
	let saida = "";
	while (saida.length < TAMANHO) {
		for (const b of aleatorio(TAMANHO * 2)) {
			// Rejeita o resto pra cada letra ter a mesma chance.
			if (b >= limite) continue;
			saida += ALFABETO[b % ALFABETO.length];
			if (saida.length === TAMANHO) break;
		}
	}
	return `${saida.slice(0, 3)}-${saida.slice(3)}`;
}

export function codigoValido(c: string): boolean {
	return new RegExp(`^[${ALFABETO}]{3}-[${ALFABETO}]{3}$`).test(c);
}
