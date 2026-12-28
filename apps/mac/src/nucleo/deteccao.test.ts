import { describe, expect, it } from "vitest";
import { acharClaude, detectarClaude, pathComClaude } from "./claude.ts";
import { detectarWorkerDoLaunchd } from "./launchd.ts";
import type { Rodar, Saida } from "./rodar.ts";

const HOME = "/Users/teste";
const ok = (saida = "", codigo: number | null = 0): Saida => ({
	codigo,
	saida,
	estourou: false,
	naoAbriu: false,
});

function ambiente(arquivos: string[], respostas: Record<string, Saida>) {
	const chamadas: { bin: string; args: string[]; env?: object }[] = [];
	const rodar: Rodar = async (bin, args, o) => {
		chamadas.push({ bin, args, env: o?.env });
		return respostas[`${bin} ${args.join(" ")}`] ?? ok("", 127);
	};
	return {
		a: {
			home: HOME,
			usuario: "teste",
			existe: (p: string) => arquivos.includes(p),
			rodar,
		},
		chamadas,
	};
}

describe("detecção do Claude Code", () => {
	it("acha o instalador nativo sem depender do PATH do Terminal", async () => {
		const c = `${HOME}/.local/bin/claude`;
		const { a, chamadas } = ambiente([c], { [`${c} auth status`]: ok("{}") });
		expect(await detectarClaude(a)).toEqual({ tipo: "logado", caminho: c });
		// Não precisou perguntar ao shell, e o PATH passado inclui a pasta dele.
		expect(chamadas.map((x) => x.bin)).toEqual([c]);
		expect(chamadas[0]?.env).toMatchObject({
			// Sem USER o claude não acha o login no Keychain e diz que está deslogado.
			USER: "teste",
			HOME,
			PATH: `${HOME}/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
		});
	});

	it("exit 1 do `claude auth status` é deslogado", async () => {
		const c = "/opt/homebrew/bin/claude";
		const { a } = ambiente([c], { [`${c} auth status`]: ok("{}", 1) });
		expect(await detectarClaude(a)).toEqual({ tipo: "deslogado", caminho: c });
	});

	it("fora dos lugares conhecidos, pergunta ao shell de login", async () => {
		const c = "/caminho/estranho/claude";
		const { a } = ambiente([c], {
			"/bin/zsh -ilc command -v claude": ok(`bem-vindo!\n${c}\n`),
			[`${c} auth status`]: ok(),
		});
		expect(await acharClaude(a)).toBe(c);
	});

	it("sem claude em lugar nenhum é ausente", async () => {
		const { a } = ambiente([], {});
		expect(await detectarClaude(a)).toEqual({ tipo: "ausente" });
	});

	it("o shell aponta pra algo que não existe: ausente", async () => {
		const { a } = ambiente([], {
			"/bin/zsh -ilc command -v claude": ok("/sumiu/claude\n"),
		});
		expect(await detectarClaude(a)).toEqual({ tipo: "ausente" });
	});

	it("demorou ou respondeu outro código: indeterminado, sem chutar", async () => {
		const c = `${HOME}/.local/bin/claude`;
		const lento = ambiente([c], {
			[`${c} auth status`]: {
				codigo: null,
				saida: "",
				estourou: true,
				naoAbriu: false,
			},
		});
		expect(await detectarClaude(lento.a)).toMatchObject({
			tipo: "indeterminado",
			motivo: "o Claude Code demorou demais pra responder",
		});
		const estranho = ambiente([c], { [`${c} auth status`]: ok("", 2) });
		expect(await detectarClaude(estranho.a)).toMatchObject({
			tipo: "indeterminado",
		});
	});

	it("PATH sem claude ainda tem o básico do sistema", () => {
		expect(pathComClaude(null)).toBe("/usr/bin:/bin:/usr/sbin:/sbin");
	});
});

describe("worker antigo no launchd", () => {
	const base = { uid: 501, home: HOME };
	const plist = `${HOME}/Library/LaunchAgents/com.decidas.worker.plist`;

	it("carregado e rodando: mostra o pid, sem mexer no serviço", async () => {
		const chamadas: string[][] = [];
		const r = await detectarWorkerDoLaunchd({
			...base,
			existe: (p) => p === plist,
			rodar: async (bin, args) => {
				chamadas.push([bin, ...args]);
				return ok("com.decidas.worker = {\n\tstate = running\n\tpid = 4242\n}");
			},
		});
		expect(r).toEqual({ carregado: true, pid: 4242, instalado: true });
		expect(chamadas).toEqual([
			["/bin/launchctl", "print", "gui/501/com.decidas.worker"],
		]);
	});

	it("não carregado: launchctl print sai com erro", async () => {
		const r = await detectarWorkerDoLaunchd({
			...base,
			existe: () => false,
			rodar: async () => ok("Could not find service", 113),
		});
		expect(r).toEqual({ carregado: false, pid: null, instalado: false });
	});

	it("carregado mas parado (sem pid)", async () => {
		const r = await detectarWorkerDoLaunchd({
			...base,
			existe: () => true,
			rodar: async () => ok("state = not running\n"),
		});
		expect(r).toEqual({ carregado: true, pid: null, instalado: true });
	});
});
