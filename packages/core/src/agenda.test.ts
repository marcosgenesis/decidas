import { describe, expect, it } from "vitest";
import { opcoesAdiamento, proximoResumo } from "./agenda.ts";

// Datas no fuso local: segunda, 21/12/2026.
const seg = (h: number, m = 0) => new Date(2026, 11, 21, h, m);

describe("proximoResumo", () => {
	it("pega o próximo horário do mesmo dia", () => {
		expect(proximoResumo(seg(10))).toEqual(new Date(2026, 11, 21, 13, 0));
		expect(proximoResumo(seg(13))).toEqual(new Date(2026, 11, 21, 17, 30));
	});
	it("pula pro dia útil seguinte", () => {
		expect(proximoResumo(seg(18))).toEqual(new Date(2026, 11, 22, 9, 0));
		// sexta 25/12 às 18h → segunda 28/12 às 9h
		expect(proximoResumo(new Date(2026, 11, 25, 18))).toEqual(
			new Date(2026, 11, 28, 9, 0),
		);
	});
});

describe("opcoesAdiamento", () => {
	it("na segunda à tarde oferece hoje, amanhã, sexta e próxima segunda", () => {
		const o = opcoesAdiamento(seg(13));
		expect(o.map((x) => x.rotulo)).toEqual([
			"Hoje à noite",
			"Amanhã de manhã",
			"Sexta-feira",
			"Próxima semana",
		]);
		expect(o[2]?.ate).toEqual(new Date(2026, 11, 25, 9, 0));
		expect(o[3]?.ate).toEqual(new Date(2026, 11, 28, 9, 0));
	});
	it("tira 'hoje à noite' quando já está tarde e não repete sexta na quinta", () => {
		const quinta = new Date(2026, 11, 24, 17, 30);
		expect(opcoesAdiamento(quinta).map((x) => x.rotulo)).toEqual([
			"Amanhã de manhã",
			"Próxima semana",
		]);
	});
});
