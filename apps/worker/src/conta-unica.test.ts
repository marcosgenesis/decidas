import {
	contasParaAvisar,
	listarContas,
} from "@decidas/core/central/estado-conector";
import type { Db } from "@decidas/core/db";
import { tabelas as t } from "@decidas/core/db";
import { criarDbTeste } from "@decidas/core/db/teste";
import { beforeAll, beforeEach, expect, it } from "vitest";
import { LeitorContaUnica } from "./conta-unica.ts";

const AGORA = new Date("2026-12-22T12:00:00Z");
const depois = (min: number) => new Date(AGORA.getTime() + min * 60_000);

let db: Db;
let login: string | null;
let recusados: Set<string>;
let desdes: (Date | null)[];
let leitor: LeitorContaUnica;

const criar = () =>
	new LeitorContaUnica({
		fonte: "gmail",
		intervaloMs: 120_000,
		lerLogin: () => login,
		identificar: async () => {
			if (recusados.has(login as string)) throw new Error("REVOGADO");
			return `conta-${login?.[0]}`;
		},
		buscar: async (l) => {
			desdes.push(l.desde);
			return { mensagens: [], cursor: "1" };
		},
		loginRecusado: (e) => String(e).includes("REVOGADO"),
		desconectar: async () => {},
	});

beforeAll(async () => {
	db = await criarDbTeste();
});
beforeEach(async () => {
	await db.delete(t.conector);
	login = "a1";
	recusados = new Set();
	desdes = [];
	leitor = criar();
});

it("lê no intervalo e continua de onde parou depois de reiniciar", async () => {
	await leitor.ciclo(db, AGORA);
	await leitor.ciclo(db, depois(1));
	await criar().ciclo(db, depois(600));
	expect(desdes).toEqual([null, AGORA]);
});

it("login recusado para; o novo volta sozinho, sem perder o ponto", async () => {
	await leitor.ciclo(db, AGORA);
	recusados.add("a1");
	await leitor.ciclo(db, depois(5));
	expect(leitor.parado).toBe(true);
	expect(await contasParaAvisar(db)).toHaveLength(1);
	await leitor.ciclo(db, depois(60));
	expect((await listarContas(db))[0]?.falhas).toBe(1);

	login = "a2";
	await leitor.ciclo(db, depois(61));
	expect(leitor.parado).toBe(false);
	expect(desdes).toEqual([null, AGORA]);
	expect((await listarContas(db))[0]).toMatchObject({
		erro: null,
		precisaDeVoce: false,
	});
});

it("sem login no Keychain avisa; login de outra conta faz Varredura", async () => {
	await leitor.ciclo(db, AGORA);
	login = null;
	await leitor.ciclo(db, depois(5));
	expect(await contasParaAvisar(db)).toHaveLength(1);
	login = "b1";
	await leitor.ciclo(db, depois(6));
	expect(desdes).toEqual([null, null]);
	expect((await listarContas(db)).map((c) => c.contaId)).toEqual(["conta-b"]);
});
