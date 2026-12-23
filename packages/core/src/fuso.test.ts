import { describe, expect, it } from "vitest";
import { opcoesAdiamento, proximoResumo } from "./agenda.ts";
import { quandoCobrou, rotuloPrazo } from "./formato.ts";
import { inicioDoDia, instante, parede } from "./fuso.ts";

// Tudo em UTC explícito: vale igual no Mac e na Cloudflare.
const d = (iso: string) => new Date(iso);

describe("fuso do usuário", () => {
	it("vai e volta", () => {
		const x = d("2026-12-23T01:30:15.250Z");
		expect(parede(x).toISOString()).toBe("2026-12-22T22:30:15.250Z");
		expect(instante(parede(x))).toEqual(x);
	});

	it("à noite, hoje ainda é hoje", () => {
		// 22:30 do dia 22 em São Paulo; em UTC já é dia 23.
		const agora = d("2026-12-23T01:30:00Z");
		expect(inicioDoDia(agora)).toEqual(d("2026-12-22T03:00:00Z"));
		expect(proximoResumo(agora)).toEqual(d("2026-12-23T12:00:00Z"));
		expect(opcoesAdiamento(agora)[0]).toEqual({
			rotulo: "Amanhã de manhã",
			ate: d("2026-12-23T12:00:00Z"),
		});
		expect(quandoCobrou("2026-12-22T21:40:00Z", agora)).toBe("hoje às 18:40");
		expect(rotuloPrazo("2026-12-23T02:00:00Z", agora).texto).toBe(
			"Hoje, 23:00",
		);
	});
});
