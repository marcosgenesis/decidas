import { instante, parede } from "./fuso.ts";

/** Horários do Resumo em dias úteis (hora, minuto), no fuso do usuário. */
export const HORARIOS_RESUMO: ReadonlyArray<readonly [number, number]> = [
	[9, 0],
	[13, 0],
	[17, 30],
];

// Aqui "dia" é sempre o relógio de parede (ver fuso.ts): só métodos UTC.
const ehDiaUtil = (dia: Date) => dia.getUTCDay() >= 1 && dia.getUTCDay() <= 5;

function em(dia: Date, h: number, m: number): Date {
	const x = new Date(dia);
	x.setUTCHours(h, m, 0, 0);
	return instante(x);
}

function daquiA(dia: Date, dias: number): Date {
	const x = new Date(dia);
	x.setUTCDate(x.getUTCDate() + dias);
	return x;
}

/** Dias até o próximo `diaSemana`; se é hoje, o da semana que vem. */
const diasAte = (dia: Date, diaSemana: number) =>
	(diaSemana - dia.getUTCDay() + 7) % 7 || 7;

/** Próximo horário de Resumo estritamente depois de `agora`. */
export function proximoResumo(agora: Date): Date {
	const hoje = parede(agora);
	for (let dia = 0; dia < 8; dia++) {
		const base = daquiA(hoje, dia);
		if (!ehDiaUtil(base)) continue;
		for (const [h, m] of HORARIOS_RESUMO) {
			const t = em(base, h, m);
			if (t > agora) return t;
		}
	}
	throw new Error("sem horário de Resumo na próxima semana");
}

export interface OpcaoAdiamento {
	rotulo: string;
	ate: Date;
}

/** Opções do menu Adiar: hoje à noite (se ainda der), amanhã cedo, sexta e próxima segunda. */
export function opcoesAdiamento(agora: Date): OpcaoAdiamento[] {
	const opcoes: OpcaoAdiamento[] = [];
	const hoje = parede(agora);
	const hoje18 = em(hoje, 18, 0);
	if (hoje18.getTime() - agora.getTime() > 60 * 60 * 1000)
		opcoes.push({ rotulo: "Hoje à noite", ate: hoje18 });

	const amanha = daquiA(hoje, 1);
	opcoes.push({ rotulo: "Amanhã de manhã", ate: em(amanha, 9, 0) });

	const sexta = daquiA(hoje, diasAte(hoje, 5));
	if (sexta.getUTCDate() !== amanha.getUTCDate())
		opcoes.push({ rotulo: "Sexta-feira", ate: em(sexta, 9, 0) });

	const segunda = daquiA(hoje, diasAte(hoje, 1));
	opcoes.push({ rotulo: "Próxima semana", ate: em(segunda, 9, 0) });
	return opcoes;
}
