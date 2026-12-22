import { describe, expect, it } from "vitest";
import { FalhaTriagem, interpretarSaida, LimiteAtingido } from "./executor.ts";

describe("interpretarSaida", () => {
	it("devolve o structured_output validado", () => {
		const r = interpretarSaida(
			JSON.stringify({
				is_error: false,
				structured_output: {
					novas: [
						{
							mensagem_id: "m1",
							tipo: "pedido",
							titulo: "Mandar NF",
							prazo: null,
							trecho: "manda a NF",
							rascunhos: ["Mando hoje"],
						},
					],
					cobrancas: [],
					resolucoes_suspeitas: [],
				},
			}),
		);
		expect(r.novas[0]?.titulo).toBe("Mandar NF");
	});

	it("reconhece limite de uso", () => {
		const bruto = JSON.stringify({
			is_error: true,
			result: "You've hit your usage limit · resets 3pm",
		});
		expect(() => interpretarSaida(bruto)).toThrow(LimiteAtingido);
	});

	it("rejeita saída fora do schema", () => {
		const bruto = JSON.stringify({
			is_error: false,
			structured_output: { novas: [{ tipo: "x" }] },
		});
		expect(() => interpretarSaida(bruto)).toThrow(FalhaTriagem);
	});
});
