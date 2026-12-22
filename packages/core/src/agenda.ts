/** Horários do Resumo em dias úteis (hora, minuto), no fuso local da máquina. */
export const HORARIOS_RESUMO: ReadonlyArray<readonly [number, number]> = [
	[9, 0],
	[13, 0],
	[17, 30],
];

const ehDiaUtil = (d: Date) => d.getDay() >= 1 && d.getDay() <= 5;

function em(d: Date, h: number, m: number): Date {
	const x = new Date(d);
	x.setHours(h, m, 0, 0);
	return x;
}

/** Próximo horário de Resumo estritamente depois de `agora`. */
export function proximoResumo(agora: Date): Date {
	for (let dia = 0; dia < 8; dia++) {
		const base = new Date(agora);
		base.setDate(base.getDate() + dia);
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
	const hoje18 = em(agora, 18, 0);
	if (hoje18.getTime() - agora.getTime() > 60 * 60 * 1000)
		opcoes.push({ rotulo: "Hoje à noite", ate: hoje18 });

	const amanha = new Date(agora);
	amanha.setDate(amanha.getDate() + 1);
	opcoes.push({ rotulo: "Amanhã de manhã", ate: em(amanha, 9, 0) });

	const sexta = new Date(agora);
	sexta.setDate(sexta.getDate() + ((5 - sexta.getDay() + 7) % 7 || 7));
	if (sexta.getDate() !== amanha.getDate())
		opcoes.push({ rotulo: "Sexta-feira", ate: em(sexta, 9, 0) });

	const segunda = new Date(agora);
	segunda.setDate(segunda.getDate() + ((1 - segunda.getDay() + 7) % 7 || 7));
	opcoes.push({ rotulo: "Próxima semana", ate: em(segunda, 9, 0) });
	return opcoes;
}
