import { describe, expect, it } from "vitest";
import { montarEntrada } from "./prompt.ts";

const referencia = new Date("2026-12-21T12:00:00Z");

describe("montarEntrada", () => {
	it("inclui os descartes como exemplos negativos", () => {
		const entrada = JSON.parse(
			montarEntrada({
				referencia,
				pendenciasAbertas: [],
				mensagens: [],
				descartadas: [{ titulo: "Ver promoção", trecho: "50% off hoje" }],
			}),
		);
		expect(entrada.exemplos_descartados).toEqual([
			{ titulo: "Ver promoção", trecho: "50% off hoje" },
		]);
	});

	it("omite o campo quando não há descartes", () => {
		const entrada = JSON.parse(
			montarEntrada({
				referencia,
				pendenciasAbertas: [],
				mensagens: [],
				descartadas: [],
			}),
		);
		expect(entrada).not.toHaveProperty("exemplos_descartados");
	});
});
