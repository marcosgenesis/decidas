import { describe, expect, it } from "vitest";
import { CENTRAL_PADRAO, lerConfiguracao } from "./configuracao.ts";

describe("configuração do app", () => {
	it("padrões seguros: backend falso, cofre na memória, worker real, sem atualização", () => {
		expect(lerConfiguracao({})).toEqual({
			centralUrl: CENTRAL_PADRAO,
			backend: "falso",
			cofre: "memoria",
			worker: "real",
			node: null,
			rotuloLaunchd: "com.decidas.worker",
			trava: null,
			capturas: null,
			atualizacaoUrl: null,
		});
	});

	it("backend remoto ainda não existe", () => {
		expect(() => lerConfiguracao({ DECIDAS_MAC_BACKEND: "remoto" })).toThrow(
			/ainda não existe/,
		);
	});

	it("ambiente vale mais que o build; atualização só pelo build", () => {
		const c = lerConfiguracao(
			{
				DECIDAS_CENTRAL_URL: "http://127.0.0.1:3000/inicio",
				DECIDAS_MAC_COFRE: "keychain",
			},
			{
				centralUrl: "https://outro.example/inicio",
				atualizacaoUrl: "https://atualiza.example/feed",
			},
		);
		expect(c.centralUrl).toBe("http://127.0.0.1:3000/inicio");
		expect(c.cofre).toBe("keychain");
		expect(c.atualizacaoUrl).toBe("https://atualiza.example/feed");
	});
});
