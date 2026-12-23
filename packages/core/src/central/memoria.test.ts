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
			"demo-linear",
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

	it("só dá pra reabrir Resolução Suspeita, e ela volta pra fila", async () => {
		const repo = novoRepo();
		await expect(
			repo.executar({ tipo: "reabrir", pendenciaId: "demo-nf" }, agora),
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

	it("VIP vale para todas as Pendências da pessoa e sobe na fila", async () => {
		const repo = novoRepo();
		const { alvo } = await repo.preferir({
			tipo: "vip",
			pendenciaId: "demo-pr",
			ativo: true,
		});
		const c = await repo.carregar(agora);
		const pr = c.fila.find((p) => p.id === "demo-pr");
		expect(pr?.vip).toBe(true);
		expect(alvo).toBe(pr?.pessoa);
		expect(c.fila.indexOf(pr as never)).toBeLessThan(5);
	});

	it("silenciar marca a conversa e dá pra reativar", async () => {
		const repo = novoRepo();
		const pref = { tipo: "silenciar", pendenciaId: "demo-nf" } as const;
		await repo.preferir({ ...pref, ativo: true });
		const nf = () =>
			repo.carregar(agora).then((c) => c.fila.find((p) => p.id === "demo-nf"));
		expect((await nf())?.silenciada).toBe(true);
		await repo.preferir({ ...pref, ativo: false });
		expect((await nf())?.silenciada).toBe(false);
	});

	it("Pessoas: candidato vira VIP, sai dos candidatos e o Desfazer volta", async () => {
		const repo = novoRepo();
		const antes = await repo.carregarPessoas();
		const c = antes.candidatos.find((x) => x.nome === "Pedro Alves");
		if (!c) throw new Error("candidato sumiu");
		const { pessoaId } = await repo.executarPessoas({
			tipo: "vip_contato",
			...c,
		});
		const depois = await repo.carregarPessoas();
		expect(depois.vips.map((v) => v.nome)).toContain("Pedro Alves");
		expect(depois.vips.find((v) => v.nome === "Pedro Alves")?.abertas).toBe(1);
		expect(depois.candidatos.some((x) => x.nome === "Pedro Alves")).toBe(false);
		expect(
			(await repo.carregar(agora)).fila.find((p) => p.id === "demo-pr")?.vip,
		).toBe(true);

		await repo.executarPessoas({
			tipo: "vip_pessoa",
			pessoaId: pessoaId as string,
			vip: false,
		});
		expect(
			(await repo.carregarPessoas()).vips.some((v) => v.nome === "Pedro Alves"),
		).toBe(false);
	});

	it("Pessoas: conversa silenciada aparece na lista e some ao reativar", async () => {
		const repo = novoRepo();
		await repo.preferir({
			tipo: "silenciar",
			pendenciaId: "demo-pr",
			ativo: true,
		});
		const [s] = (await repo.carregarPessoas()).silenciadas;
		expect(s?.conversaId).toBeDefined();
		if (!s) return;
		await repo.executarPessoas({ tipo: "silenciar", ...s, ativo: false });
		expect((await repo.carregarPessoas()).silenciadas).toHaveLength(0);
	});
});
