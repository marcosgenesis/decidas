import type { Pendencia } from "./dominio.ts";

/** Prazo a menos disso (ou vencido) coloca a Pendência no topo. */
export const JANELA_PRAZO_PROXIMO_MS = 48 * 60 * 60 * 1000;

type Ordenavel = Pick<Pendencia, "prazo" | "cobrancas" | "criadaEm"> & {
	pessoa: Pick<NonNullable<Pendencia["pessoa"]>, "vip"> | null;
};

/**
 * Faixa de prioridade (menor = mais urgente):
 * 0 prazo próximo ou vencido · 1 cobrada · 2 Pessoa VIP · 3 demais.
 */
export function faixa(p: Ordenavel, agora: Date): number {
	if (
		p.prazo &&
		p.prazo.getTime() - agora.getTime() <= JANELA_PRAZO_PROXIMO_MS
	) {
		return 0;
	}
	if (p.cobrancas > 0) return 1;
	if (p.pessoa?.vip) return 2;
	return 3;
}

/** Compara duas Pendências pela ordem da Central (Prazo > Cobrança > VIP > idade). */
export function compararPrioridade(agora: Date) {
	return (a: Ordenavel, b: Ordenavel): number => {
		const fa = faixa(a, agora);
		const fb = faixa(b, agora);
		if (fa !== fb) return fa - fb;
		if (fa === 0) return (a.prazo?.getTime() ?? 0) - (b.prazo?.getTime() ?? 0);
		if (fa === 1 && a.cobrancas !== b.cobrancas)
			return b.cobrancas - a.cobrancas;
		if (fa === 3 && (a.prazo || b.prazo)) {
			if (!a.prazo) return 1;
			if (!b.prazo) return -1;
			return a.prazo.getTime() - b.prazo.getTime();
		}
		return a.criadaEm.getTime() - b.criadaEm.getTime();
	};
}

export function ordenarPendencias<T extends Ordenavel>(
	lista: T[],
	agora: Date,
): T[] {
	return [...lista].sort(compararPrioridade(agora));
}
