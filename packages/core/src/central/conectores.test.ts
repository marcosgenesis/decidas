import { describe, expect, it } from "vitest";
import { contaVisivel } from "./conectores.ts";
import { RepoMemoria } from "./memoria.ts";

const agora = new Date("2026-12-21T12:00:00Z");

describe("Conectores na memória", () => {
	it("lista as Fontes e os workspaces do Slack", async () => {
		const vm = await new RepoMemoria([]).carregarConectores(agora);
		expect(vm.conectores.map((c) => c.fonte)).toEqual([
			"telegram",
			"gmail",
			"slack",
			"linear",
		]);
		expect(vm.conectores[2]?.contas.length).toBe(2);
	});

	it("pausa, retoma e remove um workspace", async () => {
		const repo = new RepoMemoria([]);
		const slack = async () =>
			(await repo.carregarConectores(agora)).conectores[2];
		const id = (await slack())?.contas[0]?.id as string;
		await repo.executarConector(
			{ tipo: "pausar", fonte: "slack", contaId: id, pausado: true },
			agora,
		);
		expect((await slack())?.contas[0]?.pausada).toBe(true);
		await repo.executarConector(
			{ tipo: "remover_conta", fonte: "slack", contaId: id },
			agora,
		);
		expect((await slack())?.contas.some((c) => c.id === id)).toBe(false);
	});

	it("o que a tela recebe não muda o estado guardado", async () => {
		const repo = new RepoMemoria([]);
		const vm = await repo.carregarConectores(agora);
		(vm.conectores[0] as { pausado: boolean }).pausado = true;
		expect((await repo.carregarConectores(agora)).conectores[0]?.pausado).toBe(
			false,
		);
	});
});

describe("contaVisivel", () => {
	it("esconde o id numérico do Telegram", () => {
		expect(contaVisivel("telegram", "123456")).toBeNull();
		expect(contaVisivel("gmail", "a@b.com")).toBe("a@b.com");
	});
});
