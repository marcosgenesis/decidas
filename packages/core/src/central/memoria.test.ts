import { describe, expect, it } from "vitest";
import { pendenciasDemo } from "./demo.ts";
import { RepoMemoria } from "./memoria.ts";
import { AcaoNaoDesfeita, ATRASO_ENVIO_MS } from "./tipos.ts";
import { TransicaoInvalida } from "./transicao.ts";

// Segunda-feira, 10h.
const agora = new Date(2026, 11, 21, 10, 0);
const depois = (ms: number) => new Date(agora.getTime() + ms);
const novoRepo = () => new RepoMemoria(pendenciasDemo(agora));

describe("RepoMemoria", () => {
	it("ordena a fila por prioridade e separa as suspeitas", async () => {
		const c = await novoRepo().carregar(agora);
		expect(c.fila.map((p) => p.id)).toEqual([
			"demo-promessa", // prazo vencido
			"demo-nf", // prazo hoje
			"demo-churn", // cobrada
			"demo-kickoff",
			"demo-churrasco",
			"demo-pr",
		]);
		expect(c.suspeitas.map((p) => p.id)).toEqual(["demo-suspeita"]);
		expect(c.resolvidasHoje).toBe(0);
	});

	it("resolver tira da fila e conta como resolvida hoje", async () => {
		const repo = novoRepo();
		await repo.executar({ tipo: "feito", pendenciaId: "demo-nf" }, agora);
		const c = await repo.carregar(agora);
		expect(c.fila.some((p) => p.id === "demo-nf")).toBe(false);
		expect(c.resolvidasHoje).toBe(1);
	});

	it("adiamento some da fila e volta quando vence", async () => {
		const repo = novoRepo();
		const ate = depois(3 * 60 * 60 * 1000);
		await repo.executar(
			{ tipo: "adiar", pendenciaId: "demo-pr", ate: ate.toISOString() },
			agora,
		);
		expect((await repo.carregar(agora)).adiadas).toBe(1);
		expect(
			(await repo.carregar(agora)).fila.some((p) => p.id === "demo-pr"),
		).toBe(false);
		expect(
			(await repo.carregar(ate)).fila.some((p) => p.id === "demo-pr"),
		).toBe(true);
	});

	it("desfaz uma resposta só antes de ela sair", async () => {
		const repo = novoRepo();
		const r1 = await repo.executar(
			{ tipo: "responder", pendenciaId: "demo-nf", texto: "ok" },
			agora,
		);
		await repo.desfazer(r1.acaoId, depois(1000));
		expect(
			(await repo.carregar(agora)).fila.some((p) => p.id === "demo-nf"),
		).toBe(true);

		const r2 = await repo.executar(
			{ tipo: "responder", pendenciaId: "demo-nf", texto: "ok" },
			agora,
		);
		await expect(
			repo.desfazer(r2.acaoId, depois(ATRASO_ENVIO_MS)),
		).rejects.toBeInstanceOf(AcaoNaoDesfeita);
	});

	it("Resolução Suspeita só sai por confirmação ou reabertura", async () => {
		const repo = novoRepo();
		await expect(
			repo.executar({ tipo: "feito", pendenciaId: "demo-suspeita" }, agora),
		).rejects.toBeInstanceOf(TransicaoInvalida);
		await repo.executar(
			{ tipo: "reabrir", pendenciaId: "demo-suspeita" },
			agora,
		);
		const c = await repo.carregar(agora);
		expect(c.suspeitas).toHaveLength(0);
		expect(c.fila.some((p) => p.id === "demo-suspeita")).toBe(true);
	});

	it("recusa adiamento pro passado", async () => {
		await expect(
			novoRepo().executar(
				{
					tipo: "adiar",
					pendenciaId: "demo-pr",
					ate: depois(-1).toISOString(),
				},
				agora,
			),
		).rejects.toThrow();
	});
});
