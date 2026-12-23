import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../db/index.ts";
import { conector, evento } from "../db/schema.ts";
import { criarDbTeste } from "../db/teste.ts";
import { RepoDrizzle } from "./drizzle.ts";
import {
	abrirConta,
	concluirLeitura,
	contasParaAvisar,
	falharLeitura,
	gravarAoVivo,
	informarConexao,
	type Leitura,
	leituraDevida,
	listarContas,
	marcarAvisada,
} from "./estado-conector.ts";

const AGORA = new Date("2026-12-22T12:00:00Z");
const depois = (min: number) => new Date(AGORA.getTime() + min * 60_000);
const ALVO = { fonte: "slack", contaId: "T1" } as const;
const INTERVALO = { intervaloMs: 60_000 };

let db: Db;
let repo: RepoDrizzle;
beforeAll(async () => {
	db = await criarDbTeste();
	repo = new RepoDrizzle(db);
});
beforeEach(async () => {
	await db.delete(conector);
	await db.delete(evento);
});

const abrir = () => abrirConta(db, ALVO, { nome: "Acme", detalhe: "acme" });
const ler = async () => {
	const [c] = await listarContas(db, "slack");
	if (!c) throw new Error("sem conta");
	return c;
};
const devida = async (agora: Date, o: object = {}) => {
	const l = leituraDevida(await ler(), { ...INTERVALO, ...o }, agora);
	if (!l) throw new Error("nenhuma leitura devida");
	return l;
};
const nada = async () => "gravado";
const concluir = (l: Leitura) => concluirLeitura(db, l, {}, nada);
const registrar = () =>
	repo.executarConector(
		{ tipo: "registrar_conta", ...ALVO, nome: "Acme", detalhe: null },
		AGORA,
	);
/** Conta com a Varredura Inicial já feita em AGORA. */
async function emDia() {
	await abrir();
	await concluir(await devida(AGORA));
}

describe("até onde leu", () => {
	it("Varredura Inicial uma vez; depois parte do último ponto", async () => {
		await abrir();
		const l = await devida(AGORA);
		expect(l).toMatchObject({ varredura: true, desde: null });
		await concluir(l);
		expect(leituraDevida(await ler(), INTERVALO, AGORA)).toBeNull();
		expect(await devida(depois(5))).toMatchObject({
			varredura: false,
			desde: AGORA,
		});
	});

	it("só depois de 1 h sem ler ignora o que já foi respondido", async () => {
		await abrir();
		expect((await devida(AGORA)).ignorarRespondidas).toBe(true);
		await concluir(await devida(AGORA));
		expect((await devida(depois(60))).ignorarRespondidas).toBe(false);
		expect((await devida(depois(61))).ignorarRespondidas).toBe(true);
	});

	it("não avança se gravar as mensagens falhar, nem com tempo real", async () => {
		await emDia();
		const l = await devida(depois(5));
		await expect(
			concluirLeitura(db, l, {}, async (tx) => {
				await tx.insert(evento).values({ tipo: "x" });
				throw new Error("banco caiu");
			}),
		).rejects.toThrow("banco caiu");
		expect(await db.select().from(evento)).toHaveLength(0);
		await gravarAoVivo(db, ALVO, nada);
		await informarConexao(db, ALVO, { conectada: true, problema: null });
		expect((await ler()).lidoAte).toEqual(AGORA);
	});

	it("reabrir a conta (worker reiniciou) mantém o ponto e a pausa", async () => {
		await emDia();
		await repo.executarConector(
			{ tipo: "pausar", ...ALVO, pausado: true },
			AGORA,
		);
		expect(await abrir()).toMatchObject({ lidoAte: AGORA, pausada: true });
	});
});

describe("remoção durante a leitura", () => {
	it("joga o resultado fora e a conta não volta", async () => {
		await abrir();
		const l = await devida(AGORA);
		await repo.executarConector({ tipo: "remover_conta", ...ALVO }, AGORA);
		expect(await concluir(l)).toBeNull();
		await falharLeitura(db, l, { motivo: "x", precisaDeVoce: false }, AGORA);
		await informarConexao(db, ALVO, { conectada: true, problema: null });
		expect(await gravarAoVivo(db, ALVO, nada)).toBeNull();
		expect(await listarContas(db)).toHaveLength(0);
	});

	it("removida e conectada de novo: a leitura velha não vale", async () => {
		await abrir();
		const l = await devida(AGORA);
		await repo.executarConector({ tipo: "remover_conta", ...ALVO }, AGORA);
		await registrar();
		expect(await concluir({ ...l, criadoEm: depois(-60) })).toBeNull();
		expect((await ler()).varreduraInicialEm).toBeNull();
	});
});

describe("pedido e pausa", () => {
	const pedir = (em: Date) =>
		repo.executarConector({ tipo: "sincronizar", ...ALVO }, em);

	it("o pedido lê na hora e some quando atendido", async () => {
		await emDia();
		await pedir(AGORA);
		await concluir(await devida(AGORA));
		expect((await ler()).sincronizarPedidoEm).toBeNull();
	});

	it("pedido feito durante a leitura continua valendo", async () => {
		await emDia();
		await pedir(AGORA);
		const l = await devida(AGORA);
		await pedir(depois(1));
		await concluir(l);
		expect((await ler()).sincronizarPedidoEm).toEqual(depois(1));
	});

	it("pausada não lê nem grava; ao retomar parte de onde parou", async () => {
		await emDia();
		const pausar = (pausado: boolean, em: Date) =>
			repo.executarConector({ tipo: "pausar", ...ALVO, pausado }, em);
		await pausar(true, AGORA);
		expect(leituraDevida(await ler(), INTERVALO, depois(60))).toBeNull();
		expect(await gravarAoVivo(db, ALVO, nada)).toBeNull();
		await pausar(false, depois(60));
		expect((await devida(depois(60))).desde).toEqual(AGORA);
	});
});

describe("falhas", () => {
	const rede = { motivo: "sem rede", precisaDeVoce: false };

	it("espaça as tentativas até 15 min; o pedido tenta na hora", async () => {
		await emDia();
		let agora = depois(5);
		const esperas: number[] = [];
		for (let i = 0; i < 6; i++) {
			await falharLeitura(db, await devida(agora), rede, agora);
			const prox = (await ler()).proximaTentativaEm as Date;
			esperas.push((prox.getTime() - agora.getTime()) / 60_000);
			expect(
				leituraDevida(await ler(), { ...INTERVALO, jaPrecisa: true }, agora),
			).toBeNull();
			agora = prox;
		}
		expect(esperas).toEqual([1, 2, 4, 8, 15, 15]);
		await falharLeitura(db, await devida(agora), rede, agora);
		await repo.executarConector({ tipo: "sincronizar", ...ALVO }, agora);
		await falharLeitura(db, await devida(agora), rede, agora);
		// Pedido que falhou não fica tentando a cada ciclo.
		expect(leituraDevida(await ler(), INTERVALO, agora)).toBeNull();
	});

	it("o erro fica até uma leitura dar certo", async () => {
		await emDia();
		await falharLeitura(db, await devida(depois(5)), rede, depois(5));
		await informarConexao(db, ALVO, { conectada: true, problema: null });
		const [slack] = (await repo.carregar(AGORA)).fontes;
		expect(slack?.erro).toBe("Acme: sem rede");
		await concluir(await devida(depois(10)));
		expect(await ler()).toMatchObject({ erro: null, falhas: 0 });
	});

	it("avisa uma vez, e de novo só depois de ter voltado", async () => {
		const token = { motivo: "Token revogado", precisaDeVoce: true };
		await emDia();
		await falharLeitura(db, await devida(depois(5)), rede, depois(5));
		expect(await contasParaAvisar(db)).toHaveLength(0);
		await falharLeitura(db, await devida(depois(10)), token, depois(10));
		expect(await contasParaAvisar(db)).toHaveLength(1);
		await marcarAvisada(db, ALVO);
		await falharLeitura(db, await devida(depois(20)), rede, depois(20));
		await falharLeitura(db, await devida(depois(40)), token, depois(40));
		expect(await contasParaAvisar(db)).toHaveLength(0);
		await concluir(await devida(depois(80)));
		await falharLeitura(db, await devida(depois(90)), token, depois(90));
		expect(await contasParaAvisar(db)).toHaveLength(1);
	});
});

it("Fonte de conta única: outra conta substitui a anterior", async () => {
	const abrirGmail = (contaId: string) =>
		abrirConta(db, { fonte: "gmail", contaId }, { nome: null, unica: true });
	await abrir();
	await abrirGmail("a@x");
	await abrirGmail("b@x");
	expect((await listarContas(db)).map((c) => c.contaId)).toEqual(["T1", "b@x"]);
	const vm = await repo.carregarConectores(AGORA);
	expect(vm.conectores.map((c) => [c.fonte, c.conectado, c.conta])).toEqual([
		["telegram", false, null],
		["gmail", true, "b@x"],
		["slack", true, null],
		["linear", false, null],
	]);
	expect(vm.conectores[2]?.contas[0]?.nome).toBe("Acme");
});
