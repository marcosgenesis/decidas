import { listarContas } from "@decidas/core/central/estado-conector";
import type { Db } from "@decidas/core/db";
import { tabelas as t } from "@decidas/core/db";
import { criarDbTeste } from "@decidas/core/db/teste";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { EventoSlack } from "./socket.ts";

const falso = vi.hoisted(() => ({
	equipes: [] as { id: string; nome: string; dominio: string; eu: string }[],
	sockets: [] as {
		conectado: boolean;
		conexoes: number;
		erro: string | null;
		emitir: (e: unknown) => void;
	}[],
}));
vi.mock("@decidas/core/slack/conta", () => ({
	equipesSlack: () => falso.equipes,
}));
vi.mock("../segredos.ts", () => ({ lerSegredo: (n: string) => n }));
vi.mock("./socket.ts", () => ({
	SocketSlack: class {
		conectado = true;
		conexoes = 1;
		erro = null;
		emitir: (e: EventoSlack) => void;
		constructor(_t: string, _n: string, ao: (e: EventoSlack) => void) {
			this.emitir = ao;
			falso.sockets.push(this as never);
		}
		async iniciar() {}
		parar() {}
	},
}));
const { ConectorSlack } = await import("./conector.ts");

const MIN = 60_000;
const AGORA = new Date();
const depois = (min: number) => new Date(AGORA.getTime() + min * MIN);
const ts = (em: Date) => (em.getTime() / 1000).toFixed(6);

let db: Db;
let slack: InstanceType<typeof ConectorSlack>;
/** DMs do Slack de mentira: canal → mensagens. */
let dms: Record<string, { user: string; text: string; ts: string }[]>;
let falhar: Record<string, string>;
let aoLer: (() => Promise<void>) | null;

async function responder(url: string) {
	const u = new URL(url);
	const metodo = u.pathname.replace("/api/", "");
	const canal = u.searchParams.get("channel") ?? "";
	const erro = falhar[canal] ?? falhar[metodo];
	if (erro) return { ok: false, error: erro };
	switch (metodo) {
		case "users.conversations":
			await aoLer?.();
			return {
				ok: true,
				channels: Object.keys(dms).map((id) => ({
					id,
					is_im: true,
					user: "UANA",
				})),
			};
		case "conversations.history": {
			const desde = Number(u.searchParams.get("oldest"));
			return {
				ok: true,
				messages: (dms[canal] ?? []).filter((m) => Number(m.ts) > desde),
			};
		}
		case "search.messages":
			return { ok: true, messages: { matches: [] } };
		case "users.info":
			return { ok: true, user: { name: "ana" } };
		default:
			return { ok: true, channel: { id: canal, is_im: true, user: "UANA" } };
	}
}

beforeAll(async () => {
	db = await criarDbTeste();
});
beforeEach(async () => {
	await db.delete(t.conector);
	await db.delete(t.mensagemVista);
	await db.delete(t.filaTriagem);
	falso.equipes = [{ id: "T1", nome: "Acme", dominio: "acme", eu: "UEU" }];
	falso.sockets.length = 0;
	dms = { D1: [] };
	falhar = {};
	aoLer = null;
	slack = new ConectorSlack();
	vi.stubGlobal("fetch", async (url: string) =>
		Response.json(await responder(url)),
	);
});
afterEach(() => vi.unstubAllGlobals());

const mensagem = (texto: string, em: Date) => ({
	user: "UANA",
	text: texto,
	ts: ts(em),
});
const conta = async () => (await listarContas(db, "slack"))[0];
const naFila = async () =>
	(await db.select().from(t.filaTriagem)).map(
		(f) => (f.mensagem as { texto: string }).texto,
	);

/** Um ciclo e a leitura que ele começou por fora. */
async function ciclo(agora: Date, s = slack) {
	const antes = await conta();
	await s.ciclo(db, agora);
	await vi.waitFor(async () => {
		const c = await conta();
		const mudou =
			c?.lidoAte?.getTime() !== antes?.lidoAte?.getTime() ||
			c?.falhas !== antes?.falhas;
		if (!mudou) throw new Error("ainda lendo");
	});
	// Deixa o trabalho terminar de se desligar.
	await new Promise((r) => setTimeout(r, 5));
}

it("worker desligado: ao voltar lê o que chegou, até de conversa nova", async () => {
	await ciclo(AGORA);
	dms.D1?.push(mensagem("me manda o relatório?", depois(60)));
	dms.D2 = [mensagem("oi, primeira vez aqui, pode ajudar?", depois(90))];
	await ciclo(depois(600), new ConectorSlack());
	expect((await naFila()).sort()).toEqual([
		"me manda o relatório?",
		"oi, primeira vez aqui, pode ajudar?",
	]);
});

it("o que a Varredura descartou (já respondido) não volta depois", async () => {
	dms.D1 = [
		mensagem("me manda o contrato?", depois(-10)),
		{ ...mensagem("mandei", depois(-9)), user: "UEU" },
	];
	await ciclo(AGORA);
	await ciclo(depois(40));
	expect(await naFila()).toEqual([]);
});

it("depois de horas fora, o que você já respondeu por fora não volta", async () => {
	await ciclo(AGORA);
	const conversa = [
		mensagem("me manda o contrato?", depois(60)),
		{ ...mensagem("mandei", depois(70)), user: "UEU" },
	];
	dms.D1 = [...conversa, mensagem("e o recibo, consegue?", depois(80))];
	await ciclo(depois(300));
	expect(await naFila()).toEqual(["e o recibo, consegue?"]);
});

it("Mac dormiu: relê mesmo que a conexão pareça de pé", async () => {
	await ciclo(AGORA);
	dms.D1?.push(mensagem("consegue ver isso hoje?", depois(4)));
	await ciclo(depois(10));
	expect(await naFila()).toEqual(["consegue ver isso hoje?"]);
});

it("uma conversa falhou: não avança e tenta de novo; sem acesso, pula", async () => {
	await ciclo(AGORA);
	falhar = { D1: "internal_error" };
	await ciclo(depois(10));
	expect(await conta()).toMatchObject({ lidoAte: AGORA, falhas: 1 });

	falhar = { D1: "channel_not_found" };
	await ciclo(depois(12));
	expect(await conta()).toMatchObject({
		lidoAte: depois(12),
		falhas: 0,
		erro: null,
	});
});

it("workspace removido durante a leitura não volta", async () => {
	aoLer = async () => {
		falso.equipes = [];
		await db.delete(t.conector);
	};
	dms.D1?.push(mensagem("me manda?", AGORA));
	await slack.ciclo(db, AGORA);
	await new Promise((r) => setTimeout(r, 50));
	await slack.ciclo(db, depois(1));
	expect(await conta()).toBeUndefined();
	expect(await naFila()).toEqual([]);
});

it("tempo real: se o banco falhar, a mensagem fica pro próximo ciclo", async () => {
	await ciclo(AGORA);
	falso.sockets[0]?.emitir({
		type: "message",
		channel: "D1",
		channel_type: "im",
		...mensagem("aprova o orçamento?", depois(1)),
	});
	const real = db.transaction.bind(db);
	const caiu = vi.spyOn(db, "transaction");
	caiu.mockRejectedValueOnce(new Error("banco caiu"));
	await expect(slack.ciclo(db, depois(1))).rejects.toThrow("banco caiu");
	caiu.mockImplementation(real);
	expect(await naFila()).toEqual([]);
	await slack.ciclo(db, depois(1.5));
	expect(await naFila()).toEqual(["aprova o orçamento?"]);
	expect((await conta())?.lidoAte).toEqual(AGORA);
});

it("token recusado: para e pede você", async () => {
	await ciclo(AGORA);
	falhar = { "users.conversations": "token_revoked" };
	await ciclo(depois(10));
	expect(await conta()).toMatchObject({
		precisaDeVoce: true,
		erro: "O token foi revogado no Slack",
	});
});
