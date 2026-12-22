import { describe, expect, it } from "vitest";
import { ordenarPendencias } from "./prioridade.ts";

const agora = new Date("2026-12-21T13:00:00-03:00");
const h = (horas: number) => new Date(agora.getTime() + horas * 3600_000);

function p(
	id: string,
	o: Partial<{
		prazo: Date;
		cobrancas: number;
		vip: boolean;
		criadaEm: Date;
	}> = {},
) {
	return {
		id,
		prazo: o.prazo ?? null,
		cobrancas: o.cobrancas ?? 0,
		pessoa: o.vip ? { id: "x", nome: "X", vip: true } : null,
		criadaEm: o.criadaEm ?? h(-1),
	};
}

describe("ordenarPendencias", () => {
	it("segue Prazo próximo > Cobrança > VIP > idade", () => {
		const lista = [
			p("antiga", { criadaEm: h(-100) }),
			p("vip", { vip: true }),
			p("cobrada", { cobrancas: 1 }),
			p("prazoHoje", { prazo: h(4) }),
			p("vencida", { prazo: h(-20) }),
		];
		expect(ordenarPendencias(lista, agora).map((x) => x.id)).toEqual([
			"vencida",
			"prazoHoje",
			"cobrada",
			"vip",
			"antiga",
		]);
	});

	it("prazo distante não passa na frente de cobrança", () => {
		const lista = [
			p("prazoLonge", { prazo: h(24 * 10) }),
			p("cobrada", { cobrancas: 2 }),
		];
		expect(ordenarPendencias(lista, agora)[0]?.id).toBe("cobrada");
	});

	it("entre as demais, quem tem prazo vem antes; depois as mais antigas", () => {
		const lista = [
			p("nova", { criadaEm: h(-1) }),
			p("velha", { criadaEm: h(-50) }),
			p("comPrazo", { prazo: h(24 * 5), criadaEm: h(-0.5) }),
		];
		expect(ordenarPendencias(lista, agora).map((x) => x.id)).toEqual([
			"comPrazo",
			"velha",
			"nova",
		]);
	});

	it("mais cobranças primeiro dentro da faixa de cobrança", () => {
		const lista = [
			p("uma", { cobrancas: 1, criadaEm: h(-90) }),
			p("tres", { cobrancas: 3 }),
		];
		expect(ordenarPendencias(lista, agora)[0]?.id).toBe("tres");
	});
});
