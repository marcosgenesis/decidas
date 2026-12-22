import { describe, expect, it } from "vitest";
import {
	haQuanto,
	metaAdiamento,
	quandoCobrou,
	quandoResumo,
	rotuloPrazo,
} from "./formato.ts";

// Segunda, 21/12/2026, 10:00.
const agora = new Date(2026, 11, 21, 10, 0);
const em = (d: number, h: number, m = 0) =>
	new Date(2026, 11, d, h, m).toISOString();

describe("formato", () => {
	it("tempo relativo", () => {
		expect(haQuanto(em(21, 9, 59), agora)).toBe("há 1 min");
		expect(haQuanto(em(21, 8), agora)).toBe("há 2 h");
		expect(haQuanto(em(18, 10), agora)).toBe("há 3 dias");
	});

	it("prazo", () => {
		expect(rotuloPrazo(em(20, 18), agora)).toEqual({
			texto: "Era pra ontem",
			urgente: true,
		});
		expect(rotuloPrazo(em(21, 17), agora)).toEqual({
			texto: "Hoje, 17:00",
			urgente: true,
		});
		expect(rotuloPrazo(em(22, 9), agora)).toEqual({
			texto: "Amanhã",
			urgente: true,
		});
		expect(rotuloPrazo(em(25, 18), agora)).toEqual({
			texto: "Sexta, 25/12",
			urgente: false,
		});
	});

	it("Resumo, Adiar e Cobrança", () => {
		expect(quandoResumo(em(21, 13), agora)).toBe("às 13:00");
		expect(quandoResumo(em(22, 9), agora)).toBe("amanhã às 9:00");
		expect(metaAdiamento(em(21, 18), agora)).toBe("18:00");
		expect(metaAdiamento(em(22, 9), agora)).toBe("ter, 9:00");
		expect(metaAdiamento(em(25, 9), agora)).toBe("25/12, 9:00");
		expect(quandoCobrou(em(20, 18, 40), agora)).toBe("ontem às 18:40");
	});
});
