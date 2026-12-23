import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../db/index.ts";
import { acao, evento, mensagemVista, pendencia } from "../db/schema.ts";
import { criarDbTeste } from "../db/teste.ts";
import { RepoDrizzle } from "./drizzle.ts";
import { ATRASO_ENVIO_MS } from "./tipos.ts";
import {
	concluirEnvio,
	devolverInterrompidos,
	falharEnvio,
	iniciarEnvio,
	JANELA_RETENTATIVA_MS,
	suspeitar,
} from "./vida.ts";

const AGORA = new Date("2026-12-22T12:00:00Z");
const depois = (ms: number) => new Date(AGORA.getTime() + ms);
const HORA = 3_600_000;
const SAIDA = depois(ATRASO_ENVIO_MS);

let db: Db;
let repo: RepoDrizzle;
let seq = 0;

beforeAll(async () => {
	db = await criarDbTeste();
	repo = new RepoDrizzle(db);
});
beforeEach(async () => {
	await db.delete(pendencia);
	await db.delete(mensagemVista);
});

async function criar(): Promise<string> {
	const [p] = await db
		.insert(pendencia)
		.values({
			tipo: "pedido",
			titulo: "Mandar o relatório",
			trecho: "me manda?",
			fonte: "telegram",
			conversaId: "10",
			mensagemId: `10:${++seq}`,
			rascunhos: ["Mando hoje"],
			criadaEm: AGORA,
		})
		.returning({ id: pendencia.id });
	return p?.id as string;
}
const ler = async (id: string) =>
	(await db.select().from(pendencia).where(eq(pendencia.id, id)))[0];
const eventos = async (id: string) =>
	(await db.select().from(evento).where(eq(evento.pendenciaId, id))).map(
		(e) => e.tipo,
	);
const adiar = (id: string, ate: Date, agora = AGORA) =>
	repo.executar(
		{ tipo: "adiar", pendenciaId: id, ate: ate.toISOString() },
		agora,
	);
const responder = (id: string, agora = AGORA, texto = "Mando às 15h") =>
	repo.executar({ tipo: "responder", pendenciaId: id, texto }, agora);

async function comecar(agora = SAIDA) {
	const e = await iniciarEnvio(db, agora);
	if (!e) throw new Error("nada pra enviar");
	return e;
}

describe("a triagem marca suspeita com o cartão aberto na tela", () => {
	const suspeitarDe = (id: string) =>
		db.transaction((tx) => suspeitar(tx, id, "vou checar"));

	it("a Resposta confirmada sai mesmo assim", async () => {
		const id = await criar();
		await suspeitarDe(id);
		await responder(id);
		expect(await comecar()).toMatchObject({ texto: "Mando às 15h" });
		expect((await ler(id))?.status).toBe("feita");
	});

	it.each([
		["feito", "feita"],
		["descartar", "descartada"],
	] as const)("%s vale", async (tipo, status) => {
		const id = await criar();
		await suspeitarDe(id);
		await repo.executar({ tipo, pendenciaId: id }, AGORA);
		expect((await ler(id))?.status).toBe(status);
	});

	it("adiar vale, e Desfazer volta a perguntar se resolveu", async () => {
		const id = await criar();
		await suspeitarDe(id);
		const { acaoId } = await adiar(id, depois(HORA));
		expect((await ler(id))?.status).toBe("adiada");
		await repo.desfazer(acaoId, AGORA);
		expect(await ler(id)).toMatchObject({
			status: "suspeita",
			respostaSuspeita: "vou checar",
		});
	});
});

describe("envio", () => {
	it("só sai depois da janela de Desfazer e uma vez só", async () => {
		const id = await criar();
		await responder(id);
		expect(await iniciarEnvio(db, AGORA)).toBeNull();
		const e = await comecar();
		expect(e).toMatchObject({ texto: "Mando às 15h", conversaId: "10" });
		expect(await iniciarEnvio(db, SAIDA)).toBeNull();
		await concluirEnvio(db, e, "10:999", SAIDA);
		expect((await ler(id))?.status).toBe("feita");
		expect(await eventos(id)).toEqual([
			"responder",
			"envio_iniciado",
			"enviada",
		]);
		expect(await db.select().from(mensagemVista)).toHaveLength(1);
	});

	it("falha com Adiamento vencido: volta pra fila com motivo e texto", async () => {
		const id = await criar();
		await adiar(id, depois(HORA));
		const venceu = depois(2 * HORA);
		await responder(id, venceu);
		const saida = depois(2 * HORA + ATRASO_ENVIO_MS);
		const e = await comecar(saida);
		await falharEnvio(
			db,
			e.acaoId,
			{ tipo: "definitiva", motivo: "bloqueado" },
			saida,
		);
		const vm = await repo.carregar(saida);
		expect(vm.fila).toHaveLength(1);
		expect(vm.fila[0]?.falhaEnvio).toEqual({
			motivo: "bloqueado",
			incerta: false,
			texto: "Mando às 15h",
		});
	});

	it("certo que não saiu: tenta por 15 min desde a primeira tentativa", async () => {
		const id = await criar();
		await responder(id);
		// O Mac dormiu: a primeira tentativa é horas depois.
		const acordou = depois(9 * HORA);
		const falha = { tipo: "temporaria", motivo: "sem rede" } as const;
		let e = await comecar(acordou);
		expect(await falharEnvio(db, e.acaoId, falha, acordou)).toBe("retentar");
		expect((await ler(id))?.status).toBe("feita");
		const fim = new Date(acordou.getTime() + JANELA_RETENTATIVA_MS + 1);
		e = await comecar(fim);
		expect(await falharEnvio(db, e.acaoId, falha, fim)).toBe("devolvida");
		expect((await ler(id))?.status).toBe("aberta");
	});

	it("incerta: nunca é reenviada", async () => {
		const id = await criar();
		await responder(id);
		const e = await comecar();
		await falharEnvio(
			db,
			e.acaoId,
			{ tipo: "incerta", motivo: "tempo esgotado" },
			SAIDA,
		);
		expect(await iniciarEnvio(db, depois(HORA))).toBeNull();
		const vm = await repo.carregar(SAIDA);
		expect(vm.fila[0]?.falhaEnvio?.incerta).toBe(true);
	});

	it("worker caiu no meio: volta como incerta", async () => {
		const id = await criar();
		await responder(id);
		await comecar();
		expect(await devolverInterrompidos(db, SAIDA)).toBe(1);
		expect(await devolverInterrompidos(db, SAIDA)).toBe(0);
		expect((await ler(id))?.status).toBe("aberta");
		expect(await eventos(id)).toContain("envio_incerto");
	});
});

describe("desfazer", () => {
	it("volta ao Adiamento com a mesma data", async () => {
		const id = await criar();
		await adiar(id, depois(HORA));
		const r = await repo.executar({ tipo: "feito", pendenciaId: id }, AGORA);
		await repo.desfazer(r.acaoId, AGORA);
		expect(await ler(id)).toMatchObject({
			status: "adiada",
			adiadaAte: depois(HORA),
			resolvidaEm: null,
		});
	});

	it("recusa ação antiga depois de outra mudança", async () => {
		const id = await criar();
		const antiga = await adiar(id, depois(HORA));
		await responder(id);
		await expect(repo.desfazer(antiga.acaoId, AGORA)).rejects.toThrow(
			"mudou depois",
		);
		expect((await ler(id))?.status).toBe("feita");
	});

	it("a Resolução Suspeita também conta como mudança", async () => {
		const id = await criar();
		const antiga = await adiar(id, depois(HORA));
		await db.transaction((tx) => suspeitar(tx, id, "já mandei"));
		await expect(repo.desfazer(antiga.acaoId, AGORA)).rejects.toThrow(
			"mudou depois",
		);
	});

	it("desfaz em sequência, da última para a primeira, uma vez cada", async () => {
		const id = await criar();
		const a = await adiar(id, depois(HORA));
		const b = await repo.executar({ tipo: "feito", pendenciaId: id }, AGORA);
		await repo.desfazer(b.acaoId, AGORA);
		await repo.desfazer(a.acaoId, AGORA);
		expect((await ler(id))?.status).toBe("aberta");
		await expect(repo.desfazer(a.acaoId, AGORA)).rejects.toThrow("já foi");
	});

	it("recusa enquanto a resposta está saindo e depois que falhou", async () => {
		const id = await criar();
		const r = await responder(id);
		const e = await comecar();
		await expect(repo.desfazer(r.acaoId, AGORA)).rejects.toThrow("já foi");
		await falharEnvio(db, e.acaoId, { tipo: "definitiva", motivo: "x" }, SAIDA);
		await expect(repo.desfazer(r.acaoId, SAIDA)).rejects.toThrow("já voltou");
	});

	it("ação antiga sem a data do Adiamento volta aberta, não some", async () => {
		const id = await criar();
		await adiar(id, depois(HORA));
		const r = await repo.executar({ tipo: "feito", pendenciaId: id }, AGORA);
		await db
			.update(acao)
			.set({ adiadaAteAnterior: null })
			.where(eq(acao.id, r.acaoId));
		await repo.desfazer(r.acaoId, AGORA);
		expect((await ler(id))?.status).toBe("aberta");
	});
});

describe("Resolução Suspeita", () => {
	it('"não resolveu" leva pra fila mesmo se estava adiada', async () => {
		const id = await criar();
		await adiar(id, depois(HORA));
		await db.transaction((tx) => suspeitar(tx, id, "já mandei"));
		await repo.executar({ tipo: "reabrir", pendenciaId: id }, AGORA);
		expect((await repo.carregar(AGORA)).fila).toHaveLength(1);
		expect(await eventos(id)).toEqual(["adiar", "suspeita", "reabrir"]);
	});

	it("não mexe em Pendência já resolvida", async () => {
		const id = await criar();
		await repo.executar({ tipo: "feito", pendenciaId: id }, AGORA);
		expect(await db.transaction((tx) => suspeitar(tx, id, "já mandei"))).toBe(
			false,
		);
		expect((await ler(id))?.status).toBe("feita");
	});
});
