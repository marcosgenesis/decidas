import type { TipoFonte } from "./dominio.ts";
import { parede } from "./fuso.ts";
import { JANELA_PRAZO_PROXIMO_MS } from "./prioridade.ts";

const MIN = 60_000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;

const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const SEMANA_LONGA = [
	"Domingo",
	"Segunda",
	"Terça",
	"Quarta",
	"Quinta",
	"Sexta",
	"Sábado",
];

const NOME_FONTE: Record<TipoFonte, string> = {
	telegram: "Telegram",
	gmail: "Gmail",
	slack: "Slack",
	linear: "Linear",
};

export const nomeFonte = (f: TipoFonte) => NOME_FONTE[f];

const hora = (d: Date) => {
	const p = parede(d);
	return `${p.getUTCHours()}:${String(p.getUTCMinutes()).padStart(2, "0")}`;
};
const diaMes = (d: Date) => {
	const p = parede(d);
	return `${String(p.getUTCDate()).padStart(2, "0")}/${String(p.getUTCMonth() + 1).padStart(2, "0")}`;
};
const diaDaSemana = (d: Date) => parede(d).getUTCDay();

function diasEntre(a: Date, b: Date) {
	const dia = (d: Date) => Math.floor(parede(d).getTime() / DIA);
	return dia(b) - dia(a);
}

/** "agora", "há 5 min", "há 2 h", "há 3 dias". */
export function haQuanto(iso: string, agora: Date): string {
	const ms = agora.getTime() - new Date(iso).getTime();
	if (ms < MIN) return "agora";
	if (ms < HORA) return `há ${Math.floor(ms / MIN)} min`;
	if (ms < DIA) return `há ${Math.floor(ms / HORA)} h`;
	const dias = Math.floor(ms / DIA);
	return dias === 1 ? "há 1 dia" : `há ${dias} dias`;
}

/** Rótulo do Prazo e se ele está na faixa urgente (≤ 48h ou vencido). */
export function rotuloPrazo(
	iso: string,
	agora: Date,
): { texto: string; urgente: boolean } {
	const d = new Date(iso);
	const urgente = d.getTime() - agora.getTime() <= JANELA_PRAZO_PROXIMO_MS;
	const dias = diasEntre(agora, d);
	if (d < agora) {
		if (dias === 0) return { texto: `Venceu às ${hora(d)}`, urgente };
		if (dias === -1) return { texto: "Era pra ontem", urgente };
		return { texto: `Venceu há ${-dias} dias`, urgente };
	}
	if (dias === 0) return { texto: `Hoje, ${hora(d)}`, urgente };
	if (dias === 1) return { texto: "Amanhã", urgente };
	return { texto: `${SEMANA_LONGA[diaDaSemana(d)]}, ${diaMes(d)}`, urgente };
}

/** "17:30" hoje, "amanhã às 9:00", "seg às 9:00". */
export function quandoResumo(iso: string, agora: Date): string {
	const d = new Date(iso);
	const dias = diasEntre(agora, d);
	if (dias === 0) return `às ${hora(d)}`;
	if (dias === 1) return `amanhã às ${hora(d)}`;
	return `${SEMANA[diaDaSemana(d)]} às ${hora(d)}`;
}

/** Complemento das opções do menu Adiar: "18:00", "ter, 9:00", "26/12, 9:00". */
export function metaAdiamento(iso: string, agora: Date): string {
	const d = new Date(iso);
	const dias = diasEntre(agora, d);
	if (dias === 0) return hora(d);
	if (dias === 1) return `${SEMANA[diaDaSemana(d)]}, ${hora(d)}`;
	return `${diaMes(d)}, ${hora(d)}`;
}

/** Quando a Cobrança chegou: "hoje às 9:12", "ontem às 18:40", "12/12 às 10:00". */
export function quandoCobrou(iso: string, agora: Date): string {
	const d = new Date(iso);
	const dias = diasEntre(d, agora);
	if (dias === 0) return `hoje às ${hora(d)}`;
	if (dias === 1) return `ontem às ${hora(d)}`;
	return `${diaMes(d)} às ${hora(d)}`;
}

const doisDigitos = (n: number) => String(n).padStart(2, "0");

/** "09:12". */
export function horaCurta(d: string | Date): string {
	const p = parede(new Date(d));
	return `${doisDigitos(p.getUTCHours())}:${doisDigitos(p.getUTCMinutes())}`;
}

/** "09:12:40.020", pra comparar passos de uma mesma ação. */
export function horaCheia(d: string | Date): string {
	return parede(new Date(d)).toISOString().slice(11, 23);
}

/** Hora com milésimos no mesmo dia da referência; senão, "22/12, 18:22". */
export function horaPerto(d: string | Date, referencia: string | Date): string {
	const [a, b] = [new Date(d), new Date(referencia)];
	return diasEntre(a, b) === 0 ? horaCheia(a) : `${diaMes(a)}, ${horaCurta(a)}`;
}

/** Título de um grupo de dias: "Hoje", "Ontem", "Segunda, 21/12". */
export function rotuloDia(iso: string, agora: Date): string {
	const d = new Date(iso);
	const dias = diasEntre(d, agora);
	if (dias === 0) return "Hoje";
	if (dias === 1) return "Ontem";
	return `${SEMANA_LONGA[diaDaSemana(d)]}, ${diaMes(d)}`;
}

export const primeiroNome = (nome: string) => nome.split(/\s+/)[0] ?? nome;
