import { RepoDrizzle } from "@decidas/core/central/drizzle";
import { listarContas } from "@decidas/core/central/estado-conector";
import { lerMilagre } from "@decidas/core/central/milagre";
import type { Db } from "@decidas/core/db";
import { tabelas as t } from "@decidas/core/db";
import { criarDbTeste } from "@decidas/core/db/teste";
import { beforeEach, expect, it } from "vitest";
import { AbridorDeChats } from "./chats.ts";
import { FalhaMilagre, type RodarMilagre, traduzirErro } from "./cli.ts";
import { ConectorLinear } from "./linear.ts";

const AGORA = new Date("2026-12-22T12:00:00Z");
const depois = (min: number) => new Date(AGORA.getTime() + min * 60_000);

let db: Db;
let repo: RepoDrizzle;
/** O que o Milagre de mentira responde, por comando. */
let respostas: Record<string, unknown>;
let pedidos: { comando: string; entrada?: Record<string, unknown> }[];

const rodar: RodarMilagre = async (comando, entrada) => {
	const c = comando.join(" ");
	pedidos.push({ comando: c, entrada });
	const r = respostas[c];
	if (r instanceof Error) throw r;
	return r;
};
const issue = (key: string, type = "unstarted") => ({
	key,
	title: `Issue ${key}`,
	url: `https://linear.app/acme/issue/${key}`,
	description: "**Oi**",
	state: { name: type, type },
});
const issues = (...lista: ReturnType<typeof issue>[]) => {
	respostas["linear issues"] = { issues: lista, workspace: "acme" };
};

beforeEach(async () => {
	db = await criarDbTeste();
	repo = new RepoDrizzle(db);
	pedidos = [];
	respostas = {
		"linear status": {
			connected: true,
			workspaces: [{ id: "acme", organization: { name: "Acme" } }],
		},
		"chats ensure": {
			path: "/m/chats",
			state: {
				worktrees: {
					9: { id: 9, path: "/m/outra" },
					1: { id: 1, path: "/m/chats" },
				},
			},
		},
		"agent models": {
			claude: [{ id: "velho" }, { id: "bom", recommended: true }],
		},
		"chat send": { sessionId: 7 },
	};
	issues();
});

const linear = () => new ConectorLinear(rodar);
const ligar = (ligado = true) =>
	repo.executarMilagre({ tipo: "ligar", ligado }, AGORA);
async function lendo() {
	await ligar();
	await linear().ciclo(db, AGORA);
	await repo.executarMilagre({ tipo: "ler_workspace", id: "acme" }, AGORA);
}
const fila = async (agora = AGORA) => (await repo.carregar(agora)).fila;

it("desligado, não chama o Milagre nem aceita pedidos", async () => {
	await linear().ciclo(db, AGORA);
	expect(pedidos).toEqual([]);
	await expect(
		repo.executarMilagre({ tipo: "ler_workspace", id: "acme" }, AGORA),
	).rejects.toThrow("desligado");
});

it("ligado, oferece os workspaces e só lê o que você escolher", async () => {
	await ligar();
	expect((await repo.carregarConectores(AGORA)).milagre.conferindo).toBe(true);
	await linear().ciclo(db, AGORA);
	const { milagre } = await repo.carregarConectores(AGORA);
	expect(milagre).toEqual({
		ligado: true,
		conferindo: false,
		erro: null,
		disponiveis: [{ id: "acme", nome: "Acme" }],
	});
	expect(pedidos.map((p) => p.comando)).toEqual(["linear status"]);
});

it("issue a fazer vira Pendência, sem triagem, e fecha quando começa", async () => {
	await lendo();
	issues(issue("A-1"), issue("A-2", "started"));
	await linear().ciclo(db, AGORA);
	const [p, ...resto] = await fila();
	expect(resto).toEqual([]);
	expect(p).toMatchObject({
		titulo: "Issue A-1",
		trecho: "Oi",
		pessoa: "Acme",
		canal: "A-1",
		link: "https://linear.app/acme/issue/A-1",
		rascunhos: [],
	});
	expect(await db.select().from(t.filaTriagem)).toEqual([]);

	issues(issue("A-1", "started"));
	await linear().ciclo(db, depois(6));
	const c = await repo.carregar(depois(6));
	expect(c.fila).toEqual([]);
	expect(c.resolvidasHoje).toBe(1);

	// Voltou pra a fazer: é um pedido novo.
	issues(issue("A-1"));
	await linear().ciclo(db, depois(12));
	expect(await fila(depois(12))).toHaveLength(1);
});

it("a que você resolveu aqui não volta, nem reconectando o workspace", async () => {
	await lendo();
	issues(issue("A-1"));
	await linear().ciclo(db, AGORA);
	const [p] = await fila();
	await repo.executar({ tipo: "feito", pendenciaId: p?.id ?? "" }, AGORA);
	await linear().ciclo(db, depois(6));
	expect(await fila(depois(6))).toEqual([]);

	await repo.executarConector(
		{ tipo: "remover_conta", fonte: "linear", contaId: "acme" },
		depois(7),
	);
	await repo.executarMilagre({ tipo: "ler_workspace", id: "acme" }, depois(7));
	await linear().ciclo(db, depois(8));
	expect(await fila(depois(8))).toEqual([]);
});

it("erro ou workspace trocado não fecha nada", async () => {
	await lendo();
	issues(issue("A-1"));
	await linear().ciclo(db, AGORA);
	for (const [i, r] of [
		{ issues: [], workspace: "outro" },
		{ error: "sem rede", workspace: "acme" },
		new FalhaMilagre("O Milagre não está aberto neste Mac"),
	].entries()) {
		respostas["linear issues"] = r;
		await linear().ciclo(db, depois(20 * (i + 1)));
		const [c] = await listarContas(db, "linear");
		expect(c?.falhas).toBe(i + 1);
		expect(c?.precisaDeVoce).toBe(false);
	}
	expect(await fila(depois(60))).toHaveLength(1);
});

it("Milagre fechado aparece como problema e some quando volta", async () => {
	await ligar();
	respostas["linear status"] = new FalhaMilagre("fechado");
	await linear().ciclo(db, AGORA);
	expect((await lerMilagre(db)).erro).toBe("fechado");
	respostas["linear status"] = { connected: true, workspaces: [] };
	await linear().ciclo(db, depois(2));
	expect((await lerMilagre(db)).erro).toBeNull();
});

it("desligar para de ler e de contar como Fonte; religar lê na hora", async () => {
	await lendo();
	issues(issue("A-1"));
	await linear().ciclo(db, AGORA);
	await ligar(false);
	pedidos = [];
	await linear().ciclo(db, depois(30));
	expect(pedidos).toEqual([]);
	const c = await repo.carregar(depois(30));
	expect(c.fontes).toEqual([]);
	expect(c.milagre).toBe(false);
	await ligar();
	await linear().ciclo(db, AGORA);
	expect(pedidos.map((p) => p.comando)).toContain("linear issues");
});

const TOQUE = {
	id: "11111111-1111-4111-8111-111111111111",
	em: AGORA.toISOString(),
	dispositivo: "computador" as const,
	versao: null,
	tela: null,
	origem: "mac" as const,
	versaoServidor: null,
	recebidoEm: AGORA,
};
async function pedirChat() {
	await lendo();
	issues(issue("A-1"));
	await linear().ciclo(db, AGORA);
	const pendenciaId = (await fila())[0]?.id ?? "";
	const pedir = (toque?: typeof TOQUE) =>
		repo.executarMilagre(
			{ tipo: "abrir_chat", pendenciaId },
			toque ? AGORA : depois(1),
			toque,
		);
	await pedir(TOQUE);
	return pedir;
}
const historico = async () =>
	(await repo.carregarHistorico(AGORA)).acoes.find(
		(a) => a.tipo === "abrir_chat" && a.id === TOQUE.id,
	);

it("abre o Chat pedindo licença, e a Pendência continua na fila", async () => {
	const pedir = await pedirChat();
	expect((await fila())[0]?.chat?.status).toBe("abrindo");
	expect((await historico())?.resultado).toBe("esperando");
	await expect(pedir()).rejects.toThrow("já está abrindo");

	expect(await new AbridorDeChats(rodar).ciclo(db, AGORA)).toBe(true);
	expect(pedidos.at(-1)?.entrada).toMatchObject({
		projectPath: "/m/chats",
		worktreeId: 1,
		sessionId: null,
		model: "bom",
		permissionMode: "ask",
		clientMessageId: TOQUE.id,
		linearIssue: { key: "A-1", workspace: "acme" },
	});
	expect((await fila())[0]?.chat).toEqual({
		status: "aberto",
		link: "milagre://chat?project=%2Fm%2Fchats&id=7",
		erro: null,
	});
	expect((await historico())?.resultado).toBe("salva");
});

it("se não abriu, conta o motivo e deixa pedir de novo", async () => {
	const pedir = await pedirChat();
	respostas["chat send"] = new FalhaMilagre("demorou", true);
	expect(await new AbridorDeChats(rodar).ciclo(db, AGORA)).toBe(false);
	expect((await fila())[0]?.chat).toMatchObject({
		status: "falhou",
		erro: "demorou. Confira lá se o Chat abriu",
	});
	expect(await historico()).toMatchObject({
		resultado: "falhou",
		problema: true,
	});
	await pedir();
	expect((await fila())[0]?.chat?.status).toBe("abrindo");
});

it("pedido velho ou interrompido não abre sozinho depois", async () => {
	await pedirChat();
	const chats = new AbridorDeChats(rodar);
	expect(await chats.ciclo(db, depois(11))).toBe(false);
	expect((await fila())[0]?.chat?.erro).toBe("O Mac não respondeu a tempo");

	await db.update(t.chatMilagre).set({ status: "abrindo" });
	expect(await new AbridorDeChats(rodar).ciclo(db, AGORA)).toBe(false);
	expect((await fila())[0]?.chat?.status).toBe("falhou");
	expect(pedidos.some((p) => p.comando === "chat send")).toBe(false);
});

it("traduz os erros da CLI", () => {
	expect(
		traduzirErro('{"error":{"code":"ENOENT","message":"no such file"}}'),
	).toBe("O Milagre não está aberto neste Mac");
	expect(
		traduzirErro('{"error":{"code":"COMMAND_FAILED","message":"Nope."}}'),
	).toBe("O Milagre respondeu: Nope.");
});
