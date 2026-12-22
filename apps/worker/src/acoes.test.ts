import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { RepoDrizzle } from "@decidas/core/central/drizzle";
import type { Db } from "@decidas/core/db";
import { tabelas as t } from "@decidas/core/db";
import { criarDbTeste } from "@decidas/core/db/teste";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
	antesDeEnviar,
	cicloAcoes,
	EnvioImpossivel,
	EnvioNaoSaiu,
	nemConectou,
} from "./acoes.ts";

const AGORA = new Date("2026-12-22T12:00:00Z");
const SAIDA = new Date("2026-12-22T12:00:10Z");

let db: Db;
beforeAll(async () => {
	db = await criarDbTeste();
});
beforeEach(async () => {
	await db.delete(t.pendencia);
	const [p] = await db
		.insert(t.pendencia)
		.values({
			tipo: "pedido",
			titulo: "x",
			trecho: "x",
			fonte: "slack",
			conversaId: "T:C",
			mensagemId: "1",
			criadaEm: AGORA,
		})
		.returning({ id: t.pendencia.id });
	await new RepoDrizzle(db).executar(
		{ tipo: "responder", pendenciaId: p?.id as string, texto: "oi" },
		AGORA,
	);
});

/** Roda dois ciclos com um enviador e devolve quantas vezes ele foi chamado. */
async function rodar(enviar: () => Promise<{ mensagemId: string }>) {
	let chamadas = 0;
	const slack = {
		enviar: () => {
			chamadas++;
			return enviar();
		},
	};
	await cicloAcoes(db, { slack }, SAIDA);
	await cicloAcoes(db, { slack }, SAIDA);
	const [a] = await db.select().from(t.acao);
	const [p] = await db.select().from(t.pendencia);
	return { chamadas, acao: a?.status, pendencia: p?.status };
}
const falhar = (e: Error) => () => Promise.reject(e);

describe("cicloAcoes", () => {
	it("envia uma vez", async () => {
		expect(await rodar(async () => ({ mensagemId: "2" }))).toEqual({
			chamadas: 1,
			acao: "executada",
			pendencia: "feita",
		});
	});
	it("erro desconhecido não é reenviado", async () => {
		expect(await rodar(falhar(new Error("socket hang up")))).toEqual({
			chamadas: 1,
			acao: "incerta",
			pendencia: "aberta",
		});
	});
	it("impossível volta na hora", async () => {
		expect(await rodar(falhar(new EnvioImpossivel("bloqueado")))).toEqual({
			chamadas: 1,
			acao: "falhou",
			pendencia: "aberta",
		});
	});
	it("certo que não saiu tenta de novo", async () => {
		expect(await rodar(falhar(new EnvioNaoSaiu("sem rede")))).toEqual({
			chamadas: 2,
			acao: "pendente",
			pendencia: "feita",
		});
	});
	it("sem conector, volta com o motivo", async () => {
		await cicloAcoes(db, {}, SAIDA);
		expect((await db.select().from(t.acao))[0]?.status).toBe("falhou");
	});
});

describe("classificação de falhas", () => {
	it("antesDeEnviar: erro comum vira EnvioNaoSaiu, impossível continua", async () => {
		await expect(antesDeEnviar(falhar(new Error("x")))).rejects.toThrow(
			EnvioNaoSaiu,
		);
		await expect(
			antesDeEnviar(falhar(new EnvioImpossivel("x"))),
		).rejects.toThrow(EnvioImpossivel);
	});

	it("nemConectou separa conexão recusada de queda no meio do pedido", async () => {
		const servidor = createServer((req) => req.socket.destroy());
		await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
		const url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
		const erro = () =>
			fetch(url, { method: "POST", body: "x" }).catch((e) => e);
		expect(nemConectou(await erro())).toBe(false);
		await new Promise((ok) => servidor.close(ok));
		expect(nemConectou(await erro())).toBe(true);
	});
});
