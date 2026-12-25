import type { ContaConector } from "@decidas/core/central/estado-conector";
import { describe, expect, it } from "vitest";
import { EstadoDoMac, problemasDasContas } from "./estado-mac.ts";

const conta = (c: Partial<ContaConector>) => c as ContaConector;

describe("estado que o worker mostra ao app", () => {
	it("só conta como problema a conta que precisa do usuário e não está pausada", () => {
		const problemas = problemasDasContas([
			conta({
				fonte: "telegram",
				precisaDeVoce: true,
				pausada: false,
				erro: "O login expirou",
			}),
			conta({ fonte: "gmail", precisaDeVoce: true, pausada: true, erro: "x" }),
			conta({
				fonte: "slack",
				precisaDeVoce: false,
				pausada: false,
				erro: "rede",
			}),
		]);
		expect(problemas).toEqual([
			{ fonte: "telegram", motivo: "O login expirou" },
		]);
	});

	it("a última leitura vai como ISO e começa vazia", () => {
		const e = new EstadoDoMac(true);
		expect(e.estado()).toEqual({
			pausado: true,
			lendo: false,
			ultimaLeituraEm: null,
			problemas: [],
		});
		e.ultimaLeituraEm = new Date("2026-12-24T12:00:00Z");
		expect(e.estado().ultimaLeituraEm).toBe("2026-12-24T12:00:00.000Z");
	});
});
