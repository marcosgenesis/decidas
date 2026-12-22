import { describe, expect, it } from "vitest";
import type { MensagemRecebida } from "../dominio.ts";
import { cortarTrecho, LIMITE_TRECHO, planejarTriagem } from "./aplicar.ts";

const msg = (
	id: string,
	extra: Partial<MensagemRecebida> = {},
): MensagemRecebida => ({
	id,
	origem: { fonte: "telegram", conversaId: "c1", mensagemId: id },
	de: "Ana",
	doUsuario: false,
	enviadaEm: new Date(2026, 11, 21, 9),
	texto: `texto ${id}`,
	emGrupo: false,
	mencionaUsuario: false,
	automatica: false,
	...extra,
});

const nova = (mensagem_id: string, prazo: string | null = null) => ({
	mensagem_id,
	tipo: "pedido" as const,
	titulo: " Mandar relatório ",
	prazo,
	trecho: "",
	rascunhos: ["ok", " ", "beleza"],
});

describe("planejarTriagem", () => {
	it("aceita o que bate com o lote e recusa ids inventados", () => {
		const plano = planejarTriagem(
			{
				novas: [nova("m1", "2026-12-26T18:00:00-03:00"), nova("fantasma")],
				cobrancas: [{ mensagem_id: "m2", pendencia_id: "nao-existe" }],
				resolucoes_suspeitas: [],
			},
			[msg("m1"), msg("m2")],
			new Set(["p1"]),
		);
		expect(plano.novas).toHaveLength(1);
		expect(plano.novas[0]).toMatchObject({
			titulo: "Mandar relatório",
			trecho: "texto m1",
			rascunhos: ["ok", "beleza"],
		});
		expect(plano.novas[0]?.prazo?.toISOString()).toBe(
			"2026-12-26T21:00:00.000Z",
		);
		expect(plano.recusados.map((r) => r.motivo)).toEqual([
			"mensagem fora do lote",
			"id desconhecido",
		]);
	});

	it("prazo inválido vira null", () => {
		const plano = planejarTriagem(
			{ novas: [nova("m1", "sexta")], cobrancas: [], resolucoes_suspeitas: [] },
			[msg("m1")],
			new Set(),
		);
		expect(plano.novas[0]?.prazo).toBeNull();
	});

	it("Cobrança só de terceiros e uma por Pendência; Suspeita só do usuário", () => {
		const plano = planejarTriagem(
			{
				novas: [],
				cobrancas: [
					{ mensagem_id: "m1", pendencia_id: "p1" },
					{ mensagem_id: "m2", pendencia_id: "p1" },
					{ mensagem_id: "eu", pendencia_id: "p2" },
				],
				resolucoes_suspeitas: [
					{ mensagem_id: "eu", pendencia_id: "p2" },
					{ mensagem_id: "m1", pendencia_id: "p1" },
				],
			},
			[msg("m1"), msg("m2"), msg("eu", { doUsuario: true })],
			new Set(["p1", "p2"]),
		);
		expect(plano.cobrancas.map((c) => c.pendenciaId)).toEqual(["p1"]);
		expect(plano.suspeitas.map((s) => s.pendenciaId)).toEqual(["p2"]);
		expect(plano.recusados.map((r) => r.motivo)).toEqual([
			"cobrança vinda do usuário",
			"resolução suspeita sem resposta do usuário",
		]);
	});

	it("corta trechos longos", () => {
		const t = cortarTrecho("a".repeat(500));
		expect(t).toHaveLength(LIMITE_TRECHO);
		expect(t.endsWith("…")).toBe(true);
	});
});
