import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { lancadorDeNode } from "./lancar.ts";
import {
	atrasoDoReinicio,
	type EstadoSupervisor,
	type OpcoesSupervisor,
	Supervisor,
} from "./supervisor.ts";

/*
 * Testes com um worker falso de verdade (outro processo Node): queda,
 * reinício, worker travado, pausa, encerramento e a trava contra dois.
 * Tempos curtos pra rodar em poucos segundos.
 */

const FALSO = fileURLToPath(
	new URL("../teste/worker-falso.ts", import.meta.url),
);

let pasta: string;
let registro: string;
let trava: string;
const vivos: Supervisor[] = [];

beforeEach(() => {
	pasta = mkdtempSync(join(tmpdir(), "supervisor-"));
	registro = join(pasta, "registro.txt");
	trava = join(pasta, "worker.pid");
});
afterEach(async () => {
	await Promise.all(vivos.splice(0).map((s) => s.parar()));
	rmSync(pasta, { recursive: true, force: true });
});

function supervisor(
	env: Record<string, string> = {},
	o: Partial<OpcoesSupervisor> = {},
) {
	const mudancas: EstadoSupervisor[] = [];
	const subidas: number[] = [];
	const lancar = lancadorDeNode({
		node: process.execPath,
		script: FALSO,
		env: { PATH: process.env.PATH, FALSO_REGISTRO: registro, ...env },
		trava,
	});
	const s = new Supervisor({
		lancar: (x) => {
			subidas.push(Date.now());
			return lancar(x);
		},
		pingMs: 100,
		pingsPerdidos: 3,
		// Folgado: Node no CI pode levar centenas de ms pra subir.
		inicioMs: 10_000,
		backoffBaseMs: 60,
		backoffMaxMs: 480,
		revisaoMs: 100,
		saidaMs: 400,
		estavelMs: 60_000,
		aoMudar: (e) => mudancas.push(e),
		...o,
	});
	vivos.push(s);
	return { s, mudancas, subidas };
}

async function ate(cond: () => boolean, ms = 4_000) {
	const fim = Date.now() + ms;
	while (!cond()) {
		if (Date.now() > fim) throw new Error("tempo esgotado");
		await new Promise((r) => setTimeout(r, 10));
	}
}

const linhas = () => {
	try {
		return readFileSync(registro, "utf8").trim().split("\n");
	} catch {
		return [];
	}
};
const eventos = () => linhas().map((l) => l.split(" ").slice(1).join(" "));

describe("supervisor do worker", () => {
	it("backoff dobra até o teto", () => {
		expect(
			[1, 2, 3, 4, 10].map((n) => atrasoDoReinicio(n, 1000, 8000)),
		).toEqual([1000, 2000, 4000, 8000, 8000]);
	});

	it("sobe o worker e mostra o estado que ele diz, não um ok fixo", async () => {
		const { s } = supervisor({ FALSO_PROBLEMA: "telegram:O login expirou" });
		s.iniciar();
		await ate(() => s.estado().fase === "rodando");
		await ate(() => (s.estado().ultimoSinalEm ?? 0) > 0);
		expect(s.estado().worker?.problemas).toEqual([
			{ fonte: "telegram", motivo: "O login expirou" },
		]);
	});

	it("worker que cai volta com espera crescente", async () => {
		const atrasos: number[] = [];
		const { s, subidas } = supervisor(
			{ FALSO_CAI_APOS_MS: "20" },
			{
				aoMudar: (e) => {
					if (e.fase === "esperando" && e.proximaTentativaEm)
						atrasos.push(e.proximaTentativaEm - Date.now());
				},
			},
		);
		s.iniciar();
		await ate(() => atrasos.length >= 4, 8_000);
		// Backoff de 60 ms dobrando até o teto de 480 ms.
		const esperado = [60, 120, 240, 480];
		atrasos.slice(0, 4).forEach((a, i) => {
			expect(a).toBeGreaterThan((esperado[i] ?? 0) - 15);
			expect(a).toBeLessThanOrEqual(esperado[i] ?? 0);
		});
		expect(subidas.length).toBeGreaterThanOrEqual(4);
		expect(s.estado().quedas).toBeGreaterThanOrEqual(4);
		expect(eventos().filter((e) => e === "caiu").length).toBeGreaterThanOrEqual(
			4,
		);
	});

	it("worker travado (sem pong) é morto e reiniciado", async () => {
		const { s, subidas } = supervisor({ FALSO_MUDO: "1" });
		s.iniciar();
		await ate(() => subidas.length >= 2);
		expect(s.estado().motivo).toBe("O leitor parou de responder");
	});

	it("worker lento pra subir não é morto antes do prazo de início", async () => {
		// Fica pronto em 500 ms; com pings a cada 50 ms, contar ping perdido
		// durante a subida mataria o worker em 150 ms.
		const { s, subidas } = supervisor(
			{ FALSO_ATRASO_MS: "500" },
			{ pingMs: 50 },
		);
		s.iniciar();
		await ate(() => s.estado().fase === "rodando");
		expect(subidas).toHaveLength(1);
	});

	it("worker que nunca dá sinal é morto no fim do prazo de início", async () => {
		const { s, subidas } = supervisor(
			{ FALSO_MUDO: "tudo" },
			{ inicioMs: 300 },
		);
		s.iniciar();
		await ate(() => subidas.length >= 2);
		expect(s.estado().motivo).toBe("O leitor não respondeu ao abrir");
	});

	it("pausa chega ao worker e vale pro próximo depois de uma queda", async () => {
		const { s, subidas } = supervisor({ FALSO_CAI_APOS_MS: "1500" });
		s.iniciar();
		await ate(() => s.estado().fase === "rodando");
		s.pausar();
		await ate(() => s.estado().worker?.pausado === true);
		await ate(
			() => subidas.length >= 2 && s.estado().fase === "rodando",
			6_000,
		);
		expect(eventos()).toContain("subiu pausado=true");
		expect(s.estado().worker?.pausado).toBe(true);
		s.retomar();
		await ate(() => s.estado().worker?.pausado === false);
	});

	it("ler agora só vai quando não está pausado", async () => {
		const { s } = supervisor();
		s.iniciar();
		await ate(() => s.estado().fase === "rodando");
		s.lerAgora();
		await ate(() => s.estado().worker?.lendo === true);
		s.pausar();
		s.lerAgora();
		await ate(() => eventos().includes("pausar"));
		expect(eventos().filter((e) => e === "ler-agora")).toHaveLength(1);
	});

	it("sair espera o worker terminar e não reinicia", async () => {
		const { s, subidas } = supervisor({ FALSO_SAIDA_MS: "150" });
		s.iniciar();
		await ate(() => s.estado().fase === "rodando");
		const t0 = Date.now();
		await s.parar();
		expect(Date.now() - t0).toBeGreaterThanOrEqual(140);
		expect(eventos().slice(-2)).toEqual(["sigterm", "saiu"]);
		expect(s.estado().fase).toBe("parado");
		await new Promise((r) => setTimeout(r, 200));
		expect(subidas).toHaveLength(1);
	});

	it("worker que ignora SIGTERM leva SIGKILL depois do prazo", async () => {
		const { s } = supervisor({ FALSO_TEIMOSO: "1" });
		s.iniciar();
		await ate(() => s.estado().fase === "rodando");
		const t0 = Date.now();
		await s.parar();
		expect(Date.now() - t0).toBeGreaterThanOrEqual(380);
		expect(eventos()).toContain("ignorou_sigterm");
		expect(eventos()).not.toContain("saiu");
	});

	it("nunca dois workers: o segundo espera a trava e assume quando o primeiro sai", async () => {
		const a = supervisor();
		const b = supervisor();
		a.s.iniciar();
		await ate(() => a.s.estado().fase === "rodando");
		b.s.iniciar();
		await ate(() => b.s.estado().fase === "bloqueado");
		expect(eventos()).toContain("trava_ocupada");
		const rodandoJuntos = () =>
			a.s.estado().fase === "rodando" && b.s.estado().fase === "rodando";
		expect(rodandoJuntos()).toBe(false);
		await a.s.parar();
		await ate(() => b.s.estado().fase === "rodando");
		expect(a.s.estado().fase).toBe("parado");
	});

	it("com o worker do launchd ligado, nem tenta subir o seu", async () => {
		const { s, subidas } = supervisor(
			{},
			{ bloqueio: async () => "O worker do launchd está ligado" },
		);
		s.iniciar();
		await ate(() => s.estado().fase === "bloqueado");
		await new Promise((r) => setTimeout(r, 250));
		expect(subidas).toHaveLength(0);
		expect(s.estado().motivo).toBe("O worker do launchd está ligado");
	});

	it("sem configuração não fica reiniciando sem parar", async () => {
		const { s, subidas } = supervisor(
			{ FALSO_SAIDA: "78" },
			{ backoffMaxMs: 60_000 },
		);
		s.iniciar();
		await ate(() => s.estado().fase === "sem-configuracao");
		await new Promise((r) => setTimeout(r, 300));
		expect(subidas).toHaveLength(1);
	});

	it("Node que não existe vira queda, não trava o app", async () => {
		const s = new Supervisor({
			lancar: lancadorDeNode({
				node: join(pasta, "nao-existe", "node"),
				script: FALSO,
				env: {},
				trava,
			}),
			backoffBaseMs: 60,
		});
		vivos.push(s);
		s.iniciar();
		await ate(() => s.estado().fase === "esperando");
		expect(s.estado().motivo).toMatch(/não abriu/);
	});
});
