import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../db/index.ts";
import * as t from "../db/schema.ts";
import { criarDbTeste } from "../db/teste.ts";
import { RepoDrizzle } from "./drizzle.ts";
import { type AcaoHistoricoVM, textoDaAcao } from "./historico.ts";
import { resumirErro } from "./rastro.ts";
import type { Relato, Toque } from "./toque.ts";
import { concluirEnvio, falharEnvio, iniciarEnvio, suspeitar } from "./vida.ts";

let db: Db;
let repo: RepoDrizzle;
let id: string;
const servidor = { origem: "nuvem", versaoServidor: "abc1234" } as const;

const tocar = (o: Partial<Toque> = {}): Toque => ({
	id: randomUUID(),
	em: new Date().toISOString(),
	dispositivo: "celular",
	versao: "abc1234",
	tela: { status: "aberta", versao: 0, em: new Date().toISOString() },
	...servidor,
	recebidoEm: new Date(),
	...o,
});
const responder = () =>
	({ tipo: "responder", pendenciaId: id, texto: "oi" }) as const;
const relato = (toque: Toque, rede = true): Relato => ({
	toque,
	alvo: { tipo: "responder", pendenciaId: id, texto: "oi" },
	erro: { mensagem: "Failed to fetch", em: new Date().toISOString(), rede },
});

/** Bem depois de tudo, pra janela de desfazer já ter passado. */
const depois = () => new Date(Date.now() + 60_000);
async function unica(agora = depois()): Promise<AcaoHistoricoVM> {
	const { acoes } = await repo.carregarHistorico(agora);
	expect(acoes).toHaveLength(1);
	return acoes[0] as AcaoHistoricoVM;
}
const passos = (a: AcaoHistoricoVM) =>
	a.passos
		.filter((p) => p.estado !== "volta")
		.map((p) => `${p.onde}:${p.estado}`);

beforeAll(async () => {
	db = await criarDbTeste();
	repo = new RepoDrizzle(db);
});
beforeEach(async () => {
	await db.delete(t.toque);
	await db.delete(t.pendencia);
	const [p] = await db
		.insert(t.pendencia)
		.values({
			tipo: "pedido",
			titulo: "Mandar o link",
			trecho: "x",
			fonte: "telegram",
			conversaId: "1",
			mensagemId: "1",
			remetente: "Maria Souza",
			criadaEm: new Date(),
		})
		.returning({ id: t.pendencia.id });
	id = p?.id as string;
});

describe("Histórico de ações", () => {
	it("resposta enviada passa por todos os lugares", async () => {
		await repo.executar(responder(), new Date(), tocar());
		expect((await unica()).resultado).toBe("esperando");
		const envio = await iniciarEnvio(db, depois());
		if (!envio) throw new Error("nada pra enviar");
		await concluirEnvio(db, envio, "99", depois());
		const a = await unica();
		expect(a).toMatchObject({
			resultado: "enviada",
			problema: false,
			alvo: "Maria Souza",
			texto: "oi",
			origem: "Celular",
		});
		expect(passos(a)).toEqual([
			"tela:ok",
			"servidor:ok",
			"banco:ok",
			"mac:ok",
			"fonte:ok",
		]);
	});

	it("recusada mostra a tela atrasada e guarda o texto", async () => {
		await db.transaction((tx) => suspeitar(tx, id, "já vi"));
		await repo.executar(
			{ tipo: "feito", pendenciaId: id },
			new Date(),
			tocar({
				tela: { status: "suspeita", versao: 1, em: "2026-12-23T10:00:00Z" },
			}),
		);
		const t2 = tocar();
		await expect(repo.executar(responder(), new Date(), t2)).rejects.toThrow();
		const { acoes } = await repo.carregarHistorico(depois());
		const a = acoes.find((x) => x.id === t2.id) as AcaoHistoricoVM;
		expect(a).toMatchObject({
			resultado: "recusada",
			problema: true,
			texto: "oi",
			tela: { status: "aberta", versao: 0 },
			banco: { status: "feita", versao: 2 },
		});
		expect(a.banco?.em).not.toBeNull();
		expect(a.motivo).toContain("a sua tela ainda mostrava ela aberta");
		expect(passos(a)).toEqual([
			"tela:ok",
			"servidor:erro",
			"banco:falta",
			"mac:falta",
			"fonte:falta",
		]);
	});

	it("clique que não chegou entra quando o navegador conta, uma vez só", async () => {
		const r = relato(tocar());
		await repo.relatar([r], servidor);
		await repo.relatar([r], servidor);
		const a = await unica();
		expect(a).toMatchObject({ resultado: "nao_chegou", texto: "oi" });
		expect(passos(a).slice(0, 3)).toEqual([
			"tela:ok",
			"tela:erro",
			"servidor:falta",
		]);
	});

	it.each([
		"antes",
		"depois",
	])("foi salva mas a confirmação se perdeu (relato chega %s)", async (quando) => {
		const toque = tocar();
		if (quando === "antes") await repo.relatar([relato(toque)], servidor);
		await repo.executar({ tipo: "feito", pendenciaId: id }, new Date(), toque);
		if (quando === "depois") await repo.relatar([relato(toque)], servidor);
		const a = await unica();
		expect(a.resultado).toBe("salva");
		expect(passos(a)).toContain("tela:alerta");
	});

	it("relato de recusa que o servidor já gravou não muda nada", async () => {
		const toque = tocar();
		await repo.executar(
			{ tipo: "feito", pendenciaId: id },
			new Date(),
			tocar(),
		);
		await repo.executar(responder(), new Date(), toque).catch(() => {});
		await repo.relatar([relato(toque, false)], servidor);
		const { acoes } = await repo.carregarHistorico(depois());
		expect(acoes.find((a) => a.id === toque.id)?.resultado).toBe("recusada");
	});

	it("relato de algo que não existe mais também fica", async () => {
		const r = relato(tocar());
		await repo.relatar(
			[{ ...r, alvo: { ...r.alvo, pendenciaId: "nao-e-uuid" } }],
			servidor,
		);
		expect((await unica()).pendencia).toBeNull();
	});

	it("Desfazer aceito fica dentro da ação; recusado aparece sozinho", async () => {
		const agora = new Date();
		const { acaoId } = await repo.executar(responder(), agora, tocar());
		await repo.desfazer(acaoId, agora, tocar());
		const a = await unica();
		expect(a.resultado).toBe("desfeita");
		expect(passos(a)).toEqual([
			"tela:ok",
			"servidor:ok",
			"banco:ok",
			"tela:ok",
			"banco:ok",
		]);
		await repo.desfazer(acaoId, agora, tocar()).catch(() => {});
		const { acoes } = await repo.carregarHistorico(depois());
		expect(acoes.map((x) => `${x.tipo}:${x.resultado}`).sort()).toEqual([
			"desfazer:recusada",
			"responder:desfeita",
		]);
	});

	it("junta as tentativas de envio e mostra a falha", async () => {
		await repo.executar(responder(), new Date(), tocar());
		for (let i = 0; i < 3; i++) {
			const e = await iniciarEnvio(db, depois());
			await falharEnvio(
				db,
				e?.acaoId as string,
				{ tipo: "temporaria", motivo: "sem rede" },
				depois(),
			);
		}
		const esperando = await unica();
		expect(esperando.passos.map((p) => p.titulo)).toContain(
			"Não saiu em 3 tentativas",
		);
		const e = await iniciarEnvio(db, depois());
		await falharEnvio(
			db,
			e?.acaoId as string,
			{ tipo: "definitiva", motivo: "bloqueado" },
			depois(),
		);
		const a = await unica();
		expect(a).toMatchObject({ resultado: "falhou", problema: true });
		expect(passos(a).slice(3)).toEqual([
			"mac:ok",
			"mac:alerta",
			"fonte:erro",
			"banco:alerta",
		]);
	});

	it("resposta parada há muito tempo vira problema", async () => {
		await repo.executar(responder(), new Date(), tocar());
		expect((await unica()).problema).toBe(false);
		const tarde = new Date(Date.now() + 10 * 60_000);
		expect((await unica(tarde)).problema).toBe(true);
	});

	it("ação de antes do histórico aparece sem o clique", async () => {
		await repo.executar({ tipo: "feito", pendenciaId: id }, new Date());
		const a = await unica();
		expect(a).toMatchObject({ resultado: "salva", origem: null, tela: null });
		expect(passos(a)).toEqual(["banco:ok"]);
	});

	it("VIP também entra", async () => {
		await db.update(t.pendencia).set({ contatoId: "7" });
		await repo.preferir({ tipo: "vip", pendenciaId: id, ativo: true }, tocar());
		expect(await unica()).toMatchObject({ tipo: "vip", resultado: "salva" });
	});

	it("acha pelo código do toque ou da ação", async () => {
		const toque = tocar();
		const { acaoId } = await repo.executar(responder(), new Date(), toque);
		for (const codigo of [toque.id.slice(0, 6), acaoId.slice(0, 6)]) {
			const { acoes } = await repo.carregarHistorico(depois(), codigo);
			expect(acoes.map((a) => a.id)).toEqual([toque.id]);
		}
		expect(
			(await repo.carregarHistorico(depois(), "zzzzzz")).acoes,
		).toHaveLength(0);
	});

	it("o texto pro Claude diz onde parou", async () => {
		await repo.relatar([relato(tocar())], servidor);
		expect(textoDaAcao(await unica())).toMatch(
			/NÃO CHEGOU {2}parou_em=tela[\s\S]*nunca +fonte/,
		);
	});
});

it("erro do banco não leva o texto da mensagem", () => {
	const causa = Object.assign(new Error("connection lost"), { code: "08006" });
	const e = new Error("Failed query: insert … params: segredo", {
		cause: causa,
	});
	expect(JSON.stringify(resumirErro(e))).not.toContain("segredo");
	expect(
		JSON.stringify(resumirErro(new Error("Failed query: segredo"))),
	).not.toContain("segredo");
});
