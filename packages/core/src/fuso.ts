/*
 * Datas no fuso do usuário, não no da máquina: na Cloudflare o relógio é UTC,
 * e "hoje", "9h" e "sexta" precisam significar o mesmo que no Mac.
 */

export const FUSO = "America/Sao_Paulo";

const formato = new Intl.DateTimeFormat("en-US", {
	timeZone: FUSO,
	hourCycle: "h23",
	year: "numeric",
	month: "numeric",
	day: "numeric",
	hour: "numeric",
	minute: "numeric",
	second: "numeric",
});

/**
 * O relógio de parede do usuário: leia e ajuste só com os métodos UTC
 * (`getUTCHours`, `setUTCDate`…) e volte com `instante`.
 */
export function parede(d: Date): Date {
	const p: Record<string, number> = {};
	for (const { type, value } of formato.formatToParts(d))
		p[type] = Number(value);
	return new Date(
		Date.UTC(
			p.year ?? 0,
			(p.month ?? 1) - 1,
			p.day,
			p.hour,
			p.minute,
			p.second,
			d.getUTCMilliseconds(),
		),
	);
}

/** O instante real em que o relógio de parede marca isso. */
export function instante(naParede: Date): Date {
	const alvo = naParede.getTime();
	const chute = alvo - (parede(naParede).getTime() - alvo);
	return new Date(chute - (parede(new Date(chute)).getTime() - alvo));
}

export function inicioDoDia(d: Date): Date {
	const p = parede(d);
	p.setUTCHours(0, 0, 0, 0);
	return instante(p);
}
